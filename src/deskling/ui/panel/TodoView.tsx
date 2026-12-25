import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { Todo, TodoStore } from '../../types';
import { TODO_MAX, TODO_TEXT_MAX } from './todo-changes';
import { DuePicker } from './DuePicker';
import {
  dueLabel,
  metaLabel,
  type TodoUrgency,
  todoUrgency,
} from './todo-format';

const URGENCY_CLASS: Record<TodoUrgency, string> = {
  overdue: 'text-[#d94f3d]',
  soon: 'text-[#d9822b]',
  today: 'text-[#b8860b]',
  later: 'text-[rgba(43,43,43,0.5)]',
  undated: 'text-[rgba(43,43,43,0.35)]',
};

const ARM_DELETE_MS = 2500;

/** 待办面板：正文 + 到期；未完成在前；支持编辑、拖动手动排序、两段删除。 */
export function TodoView({
  store,
  active,
}: {
  store: TodoStore;
  active: boolean;
}) {
  const original = useRef<Todo | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [text, setText] = useState('');
  const [dueAt, setDueAt] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState('');
  const [armedId, setArmedId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editDue, setEditDue] = useState<number | null>(null);
  const [editPicker, setEditPicker] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<{
    id: string;
    after: boolean;
  } | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const dueBtnRef = useRef<HTMLButtonElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const editDueRef = useRef<HTMLButtonElement>(null);
  const armTimer = useRef<number | null>(null);

  useEffect(() => {
    if (active) requestAnimationFrame(() => inputRef.current?.focus());
  }, [active]);

  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(() => {
    if (active) return;
    setPickerOpen(false);
    setEditPicker(false);
    setError('');
    setArmedId(null);
    setEditingId(null);
    setDraggingId(null);
    setDragOver(null);
    if (armTimer.current !== null) {
      window.clearTimeout(armTimer.current);
      armTimer.current = null;
    }
  }, [active]);

  useEffect(() => {
    if (editingId && !store.items.some((todo) => todo.id === editingId)) {
      if (!text) {
        setText(editText);
        setDueAt(editDue);
      }
      setError('原待办已被其他窗口删除，请核实后重新添加');
      setEditingId(null);
      setEditPicker(false);
    }
  }, [store.items, editingId, text, editText, editDue]);

  useEffect(
    () => () => {
      if (armTimer.current !== null) window.clearTimeout(armTimer.current);
    },
    [],
  );

  const submit = async () => {
    if (saving || store.items.length >= TODO_MAX) return;
    const trimmed = text.trim();
    if (!trimmed) {
      setError('先写一件要做的事');
      inputRef.current?.focus();
      return;
    }
    if (dueAt !== null && dueAt < Date.now()) {
      setError('这个时间已经过去了，换一个吧');
      return;
    }
    setSaving(true);
    setError('');
    const ok = await store.add(trimmed, dueAt);
    setSaving(false);
    if (!ok) return;
    setText('');
    setDueAt(null);
    setPickerOpen(false);
    setError('');
    inputRef.current?.focus();
  };

  const armDelete = (id: string): void => {
    if (armTimer.current !== null) window.clearTimeout(armTimer.current);
    if (armedId === id) {
      store.remove(id);
      setArmedId(null);
      return;
    }
    setArmedId(id);
    armTimer.current = window.setTimeout(() => {
      armTimer.current = null;
      setArmedId(null);
    }, ARM_DELETE_MS);
  };

  const startEdit = (todo: Todo): void => {
    original.current = todo;
    setEditingId(todo.id);
    setEditText(todo.text);
    setEditDue(todo.dueAt);
    setEditPicker(false);
    setError('');
    requestAnimationFrame(() => {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    });
  };

  const saveEdit = async () => {
    if (saving || !editingId) return;
    const trimmed = editText.trim();
    if (!trimmed) {
      setError('待办正文不能为空');
      editInputRef.current?.focus();
      return;
    }
    if (editDue !== null && editDue < Date.now()) {
      setError('这个时间已经过去了，换一个吧');
      return;
    }
    setSaving(true);
    setError('');
    const ok = await store.update(
      editingId,
      { text: trimmed, dueAt: editDue },
      original.current,
    );
    setSaving(false);
    if (!ok) return;
    setEditingId(null);
    setEditPicker(false);
    setError('');
  };

  const pendingIds = store.items
    .filter((todo) => !todo.done)
    .map((todo) => todo.id);
  const manual = store.items.some(
    (todo) => !todo.done && todo.order !== null && todo.order !== undefined,
  );

  const moveTo = (
    sourceId: string,
    targetId: string,
    placeAfter: boolean,
  ): void => {
    if (sourceId === targetId) return;
    const from = pendingIds.indexOf(sourceId);
    const to = pendingIds.indexOf(targetId);
    if (from < 0 || to < 0) return;
    const next = [...pendingIds];
    next.splice(from, 1);
    const insertAt = placeAfter
      ? (from < to ? to - 1 : to) + 1
      : from < to
        ? to - 1
        : to;
    next.splice(Math.max(0, Math.min(next.length, insertAt)), 0, sourceId);
    store.reorder(next);
  };

  // 透明窗里 HTML5 拖放经常不派发 drop，所以用手势拖动。
  const startDrag = (
    id: string,
    event: ReactPointerEvent<HTMLElement>,
  ): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const origin = event.clientY;
    setDraggingId(id);
    setDragOver(null);
    const move = (pointer: PointerEvent): void => {
      const rows = [
        ...document.querySelectorAll<HTMLElement>('#todo-list [data-todo-id]'),
      ];
      const hit = rows.find((row) => {
        const rect = row.getBoundingClientRect();
        return pointer.clientY >= rect.top && pointer.clientY <= rect.bottom;
      });
      if (!hit || hit.dataset.todoId === id) {
        setDragOver(null);
        return;
      }
      const rect = hit.getBoundingClientRect();
      setDragOver({
        id: hit.dataset.todoId ?? '',
        after: pointer.clientY > rect.top + rect.height / 2,
      });
    };
    const end = (pointer: PointerEvent): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      const rows = [
        ...document.querySelectorAll<HTMLElement>('#todo-list [data-todo-id]'),
      ];
      const hit = rows.find((row) => {
        const rect = row.getBoundingClientRect();
        return pointer.clientY >= rect.top && pointer.clientY <= rect.bottom;
      });
      const moved = Math.abs(pointer.clientY - origin) > 6;
      if (moved && hit && hit.dataset.todoId && hit.dataset.todoId !== id) {
        const rect = hit.getBoundingClientRect();
        moveTo(
          id,
          hit.dataset.todoId,
          pointer.clientY > rect.top + rect.height / 2,
        );
      }
      setDraggingId(null);
      setDragOver(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-2 px-4 pb-2.5 pt-2.5">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <input
          id="todo-input"
          ref={inputRef}
          className="cute-input"
          placeholder="记一件要做的事…"
          disabled={saving}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            if (error === '先写一件要做的事') setError('');
          }}
        />
        <button
          id="todo-due"
          ref={dueBtnRef}
          type="button"
          className={`cute-btn max-w-[130px] truncate ${
            dueAt !== null ? 'text-[#2b2b2b]' : 'text-[rgba(43,43,43,0.5)]'
          }`}
          title={dueAt !== null ? dueLabel(dueAt, now) : '设置到期时间'}
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((open) => !open)}
        >
          {dueAt !== null ? dueLabel(dueAt, now) : '无期限'}
        </button>
        <button
          id="todo-add"
          type="submit"
          disabled={
            saving ||
            store.items.length >= TODO_MAX ||
            Array.from(text.trim()).length > TODO_TEXT_MAX
          }
          className="cute-btn-primary"
        >
          添加
        </button>
      </form>

      <p role="status" className="text-[12px] text-[#655955]">
        {store.items.length >= TODO_MAX
          ? '待办已满，请先清理'
          : `还可添加 ${TODO_MAX - store.items.length} 条`}{' '}
        · {Array.from((editingId ? editText : text).trim()).length} /{' '}
        {TODO_TEXT_MAX} 字
      </p>
      {pickerOpen && (
        <DuePicker
          initial={dueAt}
          triggerRef={dueBtnRef}
          onConfirm={(at) => {
            setDueAt(at);
            setPickerOpen(false);
            setError('');
          }}
          onClear={() => {
            setDueAt(null);
            setPickerOpen(false);
            setError('');
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {editPicker && editingId && (
        <DuePicker
          initial={editDue}
          triggerRef={editDueRef}
          onConfirm={(at) => {
            setEditDue(at);
            setEditPicker(false);
          }}
          onClear={() => {
            setEditDue(null);
            setEditPicker(false);
          }}
          onClose={() => setEditPicker(false)}
        />
      )}

      {(error || store.error) && (
        <div
          id="todo-error"
          className="truncate text-[12px] text-[#d94f3d]"
          title={error || store.error}
        >
          {error || store.error}
        </div>
      )}

      <div
        id="todo-list"
        className="cute-scroll flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto"
      >
        {store.items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-black/10 px-4 py-3 text-[14px] text-[rgba(43,43,43,0.4)]">
            还没有待办。记一件要做的事，到点我会提醒你～
          </div>
        ) : (
          store.items.map((todo) => {
            const urgency = todoUrgency(todo.dueAt, now);
            const armed = armedId === todo.id;
            const editing = editingId === todo.id;
            const marker = dragOver?.id === todo.id;
            return (
              <div
                key={todo.id}
                data-todo-id={todo.id}
                className={`relative flex items-start gap-2 rounded-xl px-2 py-1.5 ${
                  draggingId === todo.id
                    ? 'bg-[rgba(74,125,255,0.08)] opacity-60'
                    : 'hover:bg-black/[0.04]'
                }`}
              >
                {marker && (
                  <span
                    className={`pointer-events-none absolute inset-x-2 h-0.5 rounded bg-[#4a7dff] ${
                      dragOver.after ? 'bottom-0' : 'top-0'
                    }`}
                  />
                )}
                <span
                  title={todo.done ? undefined : '拖动排序'}
                  className={`mt-0.5 w-3 shrink-0 select-none text-center text-[13px] leading-none ${
                    todo.done || editing
                      ? 'cursor-default text-transparent'
                      : 'cursor-grab touch-none text-[rgba(43,43,43,0.22)] hover:text-[rgba(43,43,43,0.5)] active:cursor-grabbing'
                  }`}
                  onPointerDown={(event) => {
                    if (todo.done || editing) return;
                    startDrag(todo.id, event);
                  }}
                >
                  ⋮⋮
                </span>
                <button
                  type="button"
                  aria-label={
                    (todo.done ? '标记未完成：' : '标记完成：') + todo.text
                  }
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[12px] leading-none ${
                    todo.done
                      ? 'border-[#4a7dff] bg-[#4a7dff] text-white'
                      : 'border-black/25 text-transparent hover:border-[#4a7dff]'
                  }`}
                  onClick={() => store.toggle(todo.id)}
                >
                  ✓
                </button>

                {editing ? (
                  <div className="min-w-0 flex-1">
                    <div className="flex gap-1.5">
                      <input
                        ref={editInputRef}
                        className="cute-input min-w-0 flex-1 !py-1 text-[14px]"
                        disabled={saving}
                        value={editText}
                        onChange={(event) => setEditText(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            saveEdit();
                          } else if (event.key === 'Escape') {
                            setEditingId(null);
                            setEditPicker(false);
                          }
                        }}
                      />
                      <button
                        ref={editDueRef}
                        type="button"
                        className="cute-btn max-w-[110px] truncate !px-2 !py-1 text-[11px]"
                        aria-expanded={editPicker}
                        onClick={() => setEditPicker((open) => !open)}
                      >
                        {editDue !== null ? dueLabel(editDue, now) : '无期限'}
                      </button>
                    </div>
                    <div className="mt-1 flex gap-1.5">
                      <button
                        type="button"
                        className="cute-btn-primary !px-2 !py-0.5 text-[11px]"
                        onClick={saveEdit}
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        className="cute-btn !px-2 !py-0.5 text-[11px]"
                        onClick={() => {
                          setEditingId(null);
                          setEditPicker(false);
                          setError('');
                        }}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="min-w-0 flex-1">
                    <div
                      className={`truncate text-[15px] ${
                        todo.done
                          ? 'text-[rgba(46,158,79,0.65)] line-through'
                          : 'text-[#2b2b2b]'
                      }`}
                      title={todo.text}
                      onDoubleClick={() => {
                        if (!todo.done) startEdit(todo);
                      }}
                    >
                      {todo.text}
                    </div>
                    <div
                      className={`truncate text-[12px] ${
                        todo.done
                          ? 'text-[rgba(46,158,79,0.5)]'
                          : URGENCY_CLASS[urgency]
                      }`}
                    >
                      {metaLabel(todo, now)}
                    </div>
                  </div>
                )}

                {!editing && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    {!todo.done && (
                      <button
                        type="button"
                        aria-label={'编辑：' + todo.text}
                        title="编辑"
                        className="rounded-md px-1 py-0.5 text-[12px] leading-none text-[rgba(43,43,43,0.28)] hover:bg-black/[0.05] hover:text-[#4a7dff]"
                        onClick={() => startEdit(todo)}
                      >
                        ✎
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={'删除：' + todo.text}
                      className={`rounded-md px-1.5 py-0.5 text-[12px] leading-none ${
                        armed
                          ? 'bg-[rgba(217,79,61,0.12)] text-[#d94f3d]'
                          : 'text-[rgba(43,43,43,0.28)] hover:text-[#d94f3d]'
                      }`}
                      onClick={() => armDelete(todo.id)}
                    >
                      {armed ? '确认' : '×'}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 text-[12px]">
        {manual ? (
          <button
            type="button"
            className="rounded px-2 py-0.5 text-[rgba(43,43,43,0.45)] hover:bg-black/[0.05] hover:text-[#2b2b2b]"
            title="清掉手动顺序，恢复按到期时间"
            onClick={store.clearManualOrder}
          >
            按到期排序
          </button>
        ) : (
          <span className="text-[rgba(43,43,43,0.35)]">拖动 ⋮⋮ 可手动排序</span>
        )}
        <span className="flex-1" />
        <button
          id="todo-clear-done"
          type="button"
          className="rounded px-2 py-0.5 text-[rgba(43,43,43,0.45)] hover:bg-black/[0.05] hover:text-[#2b2b2b]"
          disabled={!store.items.some((t) => t.done)}
          onBlur={() => setConfirmClear(false)}
          onClick={() => {
            if (confirmClear) store.clearDone();
            setConfirmClear(!confirmClear);
          }}
        >
          {confirmClear ? '确认清除？' : '清除已完成'}
        </button>
      </div>
    </div>
  );
}
