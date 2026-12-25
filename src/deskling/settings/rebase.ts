import type { AppSettings } from './types';

export const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
// 宠物位置等偏好可能在另一个窗口变化。保留两个窗口各自修改的字段，数组作为整体比较。
export function rebaseDraft(
  original: AppSettings,
  draft: AppSettings,
  incoming: AppSettings,
) {
  let conflict = false;
  function merge(old: unknown, local: unknown, remote: unknown): unknown {
    if (same(local, old) || same(local, remote)) return remote;
    if (same(remote, old)) return local;
    if (object(local) && object(remote) && object(old)) {
      return Object.fromEntries(
        Object.keys(local).map((k) => [k, merge(old[k], local[k], remote[k])]),
      );
    }
    conflict = true;
    return local;
  }
  const merged = merge(original, draft, incoming) as AppSettings;
  return { merged: { ...merged, updatedAt: incoming.updatedAt }, conflict };
}
