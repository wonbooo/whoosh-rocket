import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Todo, TodoStore } from '../../types';
import {
  changesFor,
  TODO_MAX,
  TODO_TEXT_MAX,
  type TodoSnapshot,
} from './todo-changes';
import { sortTodos } from './todo-policy';

let idSeq = 0;

function newTodoId(): string {
  idSeq += 1;
  return `todo-${Date.now().toString(36)}-${idSeq.toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

/** 只提交改动条目。后端返回持久化后的版本，旧回单和旧广播不得覆盖新数据。 */
export function useTodos(isDesktop: boolean): TodoStore {
  const [items, setItems] = useState<Todo[]>([]);
  const [error, setError] = useState('');
  const current = useRef<Todo[]>([]);
  const revision = useRef(-1);
  const queue = useRef(Promise.resolve());
  const apply = useCallback((data: TodoSnapshot) => {
    if (data.revision < revision.current) return;
    revision.current = data.revision;
    current.current = data.todos;
    setItems(data.todos);
  }, []);
  const refresh = useCallback(async () => {
    if (!isDesktop) return;
    try {
      apply(await invoke<TodoSnapshot>('todos_get'));
      setError('');
    } catch (reason) {
      setError(String(reason));
    }
  }, [apply, isDesktop]);

  useEffect(() => {
    if (!isDesktop) return;
    let unlisten: UnlistenFn | undefined;
    let alive = true;
    void listen<TodoSnapshot>('todos-changed', (event) => {
      if (alive && Array.isArray(event.payload?.todos)) apply(event.payload);
    })
      .then((stop) => {
        if (!alive) {
          stop();
          return;
        }
        unlisten = stop;
        void refresh();
      })
      .catch((reason) => {
        if (alive) setError(String(reason));
      });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [apply, isDesktop, refresh]);

  const commit = useCallback(
    (next: Todo[], before = current.current) => {
      const changes = changesFor(before, next);
      if (!changes.length) return Promise.resolve(true);
      if (!isDesktop) {
        apply({ todos: sortTodos(next), revision: revision.current + 1 });
        setError('');
        return Promise.resolve(true);
      }
      const saved = queue.current.then(async () => {
        try {
          const result = await invoke<TodoSnapshot>('todos_save', { changes });
          apply(result);
          setError('');
          return true;
        } catch (reason) {
          await refresh();
          setError(String(reason));
          return false;
        }
      });
      queue.current = saved.then(() => undefined);
      return saved;
    },
    [apply, refresh, isDesktop],
  );

  const add = useCallback(
    (text: string, dueAt: number | null) => {
      const trimmed = text.trim();
      if (!trimmed || Array.from(trimmed).length > TODO_TEXT_MAX) {
        setError('请输入 1 至 200 字的待办正文');
        return Promise.resolve(false);
      }
      if (current.current.length >= TODO_MAX) {
        setError('待办已满，请先清除已完成项');
        return Promise.resolve(false);
      }
      const now = Date.now();
      const manual = current.current.some(
        (todo) => todo.order !== null && todo.order !== undefined,
      );
      const maxOrder = current.current.reduce(
        (max, todo) => Math.max(max, todo.order ?? -1),
        -1,
      );
      return commit([
        ...current.current,
        {
          id: newTodoId(),
          text: trimmed,
          dueAt,
          done: false,
          createdAt: now,
          updatedAt: now,
          completedAt: null,
          lastRemindedAt: null,
          order: manual ? maxOrder + 1 : null,
        },
      ]);
    },
    [commit],
  );

  const update = useCallback(
    (
      id: string,
      patch: { text?: string; dueAt?: number | null },
      original?: Todo,
    ) => {
      const now = Date.now();
      if (
        patch.text !== undefined &&
        (!patch.text.trim() ||
          Array.from(patch.text.trim()).length > TODO_TEXT_MAX)
      ) {
        setError('请输入 1 至 200 字的待办正文');
        return Promise.resolve(false);
      }
      const base = original ? [original] : current.current;
      if (!base.some((t) => t.id === id)) {
        setError('这条待办已被删除');
        return Promise.resolve(false);
      }
      return commit(
        base.map((todo) => {
          if (todo.id !== id) return todo;
          const text = patch.text === undefined ? todo.text : patch.text.trim();
          if (!text) return todo;
          const dueAt = patch.dueAt === undefined ? todo.dueAt : patch.dueAt;
          return {
            ...todo,
            text,
            dueAt,
            updatedAt: now,
            lastRemindedAt: dueAt !== todo.dueAt ? null : todo.lastRemindedAt,
          };
        }),
        base,
      );
    },
    [commit],
  );

  /** 拖动排序：传入当前展示顺序；只给未完成项写 order，已完成保持完成时间排序。 */
  const reorder = useCallback(
    (ids: string[]) => {
      const positions = new Map(ids.map((id, index) => [id, index]));
      const now = Date.now();
      commit(
        current.current.map((todo) =>
          todo.done
            ? todo
            : {
                ...todo,
                order: positions.get(todo.id) ?? ids.length + 1000,
                updatedAt: now,
              },
        ),
      );
    },
    [commit],
  );

  const clearManualOrder = useCallback(() => {
    commit(
      current.current.map((todo) =>
        todo.order === null || todo.order === undefined
          ? todo
          : { ...todo, order: null },
      ),
    );
  }, [commit]);

  const toggle = useCallback(
    (id: string) => {
      const now = Date.now();
      commit(
        current.current.map((todo) =>
          todo.id === id
            ? {
                ...todo,
                done: !todo.done,
                completedAt: todo.done ? null : now,
                updatedAt: now,
                lastRemindedAt: todo.done ? null : todo.lastRemindedAt,
              }
            : todo,
        ),
      );
    },
    [commit],
  );

  const remove = useCallback(
    (id: string) => {
      commit(current.current.filter((todo) => todo.id !== id));
    },
    [commit],
  );

  const clearDone = useCallback(() => {
    commit(current.current.filter((todo) => !todo.done));
  }, [commit]);

  const markReminded = useCallback(
    (id: string, at: number) => {
      commit(
        current.current.map((todo) =>
          todo.id === id ? { ...todo, lastRemindedAt: at } : todo,
        ),
      );
    },
    [commit],
  );

  return {
    items,
    pending: items.filter((todo) => !todo.done).length,
    error,
    add,
    update,
    toggle,
    remove,
    clearDone,
    reorder,
    clearManualOrder,
    markReminded,
    refresh,
  };
}
