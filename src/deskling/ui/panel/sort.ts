export type SortMode = 'manual' | 'change' | 'name';

const ORDER: SortMode[] = ['manual', 'change', 'name'];

export const SORT_LABEL: Record<SortMode, string> = {
  manual: '手动',
  change: '涨幅',
  name: '名称',
};

export function cycleSort(mode: SortMode): SortMode {
  const index = ORDER.indexOf(mode);
  return ORDER[(index + 1) % ORDER.length] ?? 'manual';
}

export function readSort(key: string): SortMode {
  try {
    const saved = localStorage.getItem(key);
    return saved === 'change' || saved === 'name' ? saved : 'manual';
  } catch {
    return 'manual';
  }
}

export function writeSort(key: string, mode: SortMode): void {
  try {
    localStorage.setItem(key, mode);
  } catch {
    /* 存储不可用时只影响下次默认排序 */
  }
}
