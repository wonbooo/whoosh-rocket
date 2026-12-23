/** 把数组里的 from 项移动到 to（移动后数组里的目标下标）。 */
export function moveItem<T>(
  items: readonly T[],
  from: number,
  to: number,
): T[] {
  if (from === to || from < 0 || from >= items.length || to < 0)
    return [...items];
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item === undefined) return [...items];
  next.splice(Math.min(to, next.length), 0, item);
  return next;
}
