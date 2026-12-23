import { type PointerEvent as ReactPointerEvent, useState } from 'react';

type DropTarget = { index: number; edge: 'before' | 'after' };

/**
 * 列表拖拽排序（指针手势，不用 HTML5 拖放）。
 *
 * 透明 Tauri 窗口里 HTML5 的 dragover/drop 经常不派发（待办列表也有同样注释），
 * 所以按住 ⋮⋮ 后监听 window 的 pointermove/pointerup，按鼠标位置找目标行。
 */
export function useReorder(onMove: (from: number, to: number) => void) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  const startDrag = (
    index: number,
    event: ReactPointerEvent<HTMLElement>,
  ): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const origin = event.clientY;
    setDragIndex(index);
    setDropTarget(null);

    const rows = (): HTMLElement[] => [
      ...document.querySelectorAll<HTMLElement>('[data-reorder-row]'),
    ];
    const rowAt = (y: number): { row: HTMLElement; index: number } | null => {
      const list = rows();
      for (const [rowIndex, row] of list.entries()) {
        const rect = row.getBoundingClientRect();
        if (y >= rect.top && y <= rect.bottom) return { row, index: rowIndex };
      }
      return null;
    };

    const move = (pointer: PointerEvent): void => {
      const scroll = document.querySelector<HTMLElement>(
        '[data-reorder-scroll]',
      );
      if (scroll) {
        const rect = scroll.getBoundingClientRect();
        const edge = 26;
        if (pointer.clientY < rect.top + edge) scroll.scrollTop -= 10;
        else if (pointer.clientY > rect.bottom - edge) scroll.scrollTop += 10;
      }
      const hit = rowAt(pointer.clientY);
      if (!hit || hit.index === index) {
        setDropTarget(null);
        return;
      }
      const rect = hit.row.getBoundingClientRect();
      const edge: 'before' | 'after' =
        pointer.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
      setDropTarget({ index: hit.index, edge });
    };

    const end = (pointer: PointerEvent): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      const hit = rowAt(pointer.clientY);
      const moved = Math.abs(pointer.clientY - origin) > 6;
      if (moved && hit && hit.index !== index) {
        const rect = hit.row.getBoundingClientRect();
        const after = pointer.clientY > rect.top + rect.height / 2;
        const insert = hit.index + (after ? 1 : 0);
        const to = index < insert ? insert - 1 : insert;
        if (to !== index) onMove(index, to);
      }
      setDragIndex(null);
      setDropTarget(null);
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  const edgeOf = (index: number): 'before' | 'after' | null =>
    dragIndex !== null && dropTarget?.index === index ? dropTarget.edge : null;

  return { dragIndex, edgeOf, startDrag };
}
