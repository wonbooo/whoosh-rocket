import type { Widget, WidgetLayout } from './types';
import { overlaps } from './overlap';

export function openCell(widgets: Widget[], w = 6, h = 8): WidgetLayout {
  const candidateRows = [
    ...new Set([0, ...widgets.map(({ layout: l }) => l.y + l.h)]),
  ].sort((a, b) => a - b);
  for (const y of candidateRows)
    for (let x = 0; x + w <= 12; x++) {
      const rect = { x, y, w, h };
      if (widgets.every((item) => !overlaps(rect, item.layout))) return rect;
    }
  return { x: 0, y: candidateRows.at(-1) ?? 0, w, h };
}

/** 小窗口只调整浏览布局。原有坐标完整保留给桌面编辑与导出。 */
export function singleColumn<T extends WidgetLayout>(items: T[]): T[] {
  let y = 0;
  return [...items]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((item) => {
      const h = Math.max(item.h, 4);
      const next = { ...item, w: 12, x: 0, y, h };
      y += h;
      return next;
    });
}
