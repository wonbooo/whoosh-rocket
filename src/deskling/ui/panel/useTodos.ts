import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Todo, TodoStore } from '../../types';
import { sortTodos } from './todo-policy';

let idSeq = 0;

function newTodoId(): string {
  idSeq += 1;
  return `todo-${Date.now().toString(36)}-${idSeq.toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

/** 待办：前端持有列表，变更后整份交给 Rust 校验/排序/落盘。 */
export function useTodos(isDesktop: boolean): TodoStore {
  const [items, setItems] = useState<Todo[]>([]);
  const [error, setError] = useState('');
  const current = useRef(items);
  current.current = items;

  /** 保存串行队列：连续修改按顺序落盘，最后一份快照为准。 */
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** 本地修改序号：旧保存的返回值不能覆盖新状态。 */
  const revision = useRef(0);

  useEffect(() => {
    if (!isDesktop) return;
    let alive = true;
    void (async () => {
      try {
        const list = await invoke<Todo[]>('todos_get');
        if (!alive) return;
        current.current = list;
        setItems(list);
      } catch (reason) {
        if (alive) setError(String(reason));
      }
    })();
    return () => {
      alive = false;
    };
  }, [isDesktop]);

  // 多宠物/设置窗口共享一份待办：别的窗口保存后刷新本窗口。
  useEffect(() => {
    if (!isDesktop) return;
    let unlisten: UnlistenFn | undefined;
    let alive = true;
    void listen<Todo[]>('todos-changed', (event) => {
      if (!alive) return;
      const list = Array.isArray(event.payload) ? event.payload : [];
      current.current = list;
      setItems(list);
      setError('');
    }).then((fn) => {
      if (alive) unlisten = fn;
      else fn();
    });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [isDesktop]);

  const enqueueSave = useCallback(
    (next: Todo[]) => {
      if (!isDesktop) return;
      const mine = revision.current;
      queue.current = queue.current.then(async () => {
        try {
          const saved = await invoke<Todo[]>('todos_save', { todos: next });
          if (mine === revision.current) {
            current.current = saved;
            setItems(saved);
          }
          setError('');
        } catch (reason) {
          if (mine === revision.current) setError(String(reason));
        }
      });
    },
    [isDesktop],
  );

  const commit = useCallback(
    (next: Todo[]) => {
      const sorted = sortTodos(next);
      revision.current += 1;
      current.current = sorted;
      setItems(sorted);
      enqueueSave(sorted);
    },
    [enqueueSave],
  );

  const refresh = useCallback(async () => {
    if (!isDesktop) return;
    try {
      const list = await invoke<Todo[]>('todos_get');
      revision.current += 1;
      current.current = list;
      setItems(list);
      setError('');
    } catch (reason) {
      setError(String(reason));
    }
  }, [isDesktop]);

  const add = useCallback(
    (text: string, dueAt: number | null) => {
      const trimmed = text.trim().slice(0, 200);
      if (!trimmed) return;
      const now = Date.now();
      const manual = current.current.some(
        (todo) => todo.order !== null && todo.order !== undefined,
      );
      const maxOrder = current.current.reduce(
        (max, todo) => Math.max(max, todo.order ?? -1),
        -1,
      );
      commit([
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
    (id: string, patch: { text?: string; dueAt?: number | null }) => {
      const now = Date.now();
      commit(
        current.current.map((todo) => {
          if (todo.id !== id) return todo;
          const text =
            patch.text === undefined
              ? todo.text
              : patch.text.trim().slice(0, 200);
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
