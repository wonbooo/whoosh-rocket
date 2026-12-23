const MAX_HISTORY = 6;

export function readHistory(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is string =>
          typeof item === 'string' && item.trim().length > 0,
      )
      .map((item) => item.trim().slice(0, 32))
      .slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

export function pushHistory(key: string, query: string): string[] {
  const text = query.trim().slice(0, 32);
  if (!text) return readHistory(key);
  const next = [
    text,
    ...readHistory(key).filter((item) => item !== text),
  ].slice(0, MAX_HISTORY);
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* 存储不可用时只在内存里用 */
  }
  return next;
}
