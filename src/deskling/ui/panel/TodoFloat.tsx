import type { RefObject } from 'react';
import type { TodoStore } from '../../types';
import { TodoView } from './TodoView';

/**
 * 待办浮层：像 dsh-pet 一样挂在宠物头顶，跟着窗口一起移动；
 * 点宠物本体不会收起，点面板外空白或 ✕ 收起。
 */
export function TodoFloat({
  open,
  store,
  petHeight,
  onClose,
  panelRef,
}: {
  open: boolean;
  store: TodoStore;
  petHeight: number;
  onClose: () => void;
  panelRef: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      id="todo-panel"
      ref={panelRef}
      className="speech-card cute pointer-events-auto absolute left-1/2 z-[7] flex h-[292px] w-[min(500px,94%)] -translate-x-1/2 flex-col"
      style={{ bottom: petHeight + 10 }}
      hidden={!open}
      role="dialog"
      aria-label="待办事项"
    >
      <div className="flex h-[34px] shrink-0 items-center gap-2.5 border-b border-black/[0.07] px-4">
        <span className="text-[15px] font-semibold text-[#2b2b2b]">
          待办事项
        </span>
        <span
          className="text-[12px] text-[rgba(43,43,43,0.5)]"
          aria-live="polite"
        >
          {store.pending} 项未完成
        </span>
        <span className="flex-1" />
        <button
          id="todo-close"
          type="button"
          title="关闭"
          className="rounded-md px-2 py-0.5 text-[17px] leading-none text-[rgba(43,43,43,0.45)] hover:bg-black/[0.06] hover:text-[#2b2b2b]"
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      <TodoView store={store} active={open} />
    </div>
  );
}
