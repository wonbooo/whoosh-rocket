/** 行情自选列表：品种名统一大写，去重，最多 MAX_WATCHLIST 个。 */
export const MAX_WATCHLIST = 12;

/** 没保存过自选时默认关注黄金。 */
export const DEFAULT_WATCHLIST = ['XAUUSD'];

export const WATCHLIST_STORAGE_KEY = 'deskling.market.watchlist';

const SYMBOL_PATTERN = /^[A-Z0-9_.-]{2,24}$/;

/** 过滤非法/重复品种；传入非数组时返回空列表（调用方决定是否回落到默认值）。 */
export function normalizeWatchlist(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const symbol = item.trim().toUpperCase();
    if (!SYMBOL_PATTERN.test(symbol) || out.includes(symbol)) continue;
    out.push(symbol);
    if (out.length >= MAX_WATCHLIST) break;
  }
  return out;
}

/** 输入看起来像一个品种代码（允许直接添加，不必等搜索）。 */
export function isSymbol(value: string): boolean {
  return SYMBOL_PATTERN.test(value.trim().toUpperCase());
}

/** 从 localStorage 读取自选；没存过或解析失败时回到默认黄金。 */
export function readWatchlist(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [...DEFAULT_WATCHLIST];
    const raw = localStorage.getItem(WATCHLIST_STORAGE_KEY);
    if (raw === null) return [...DEFAULT_WATCHLIST];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? normalizeWatchlist(parsed)
      : [...DEFAULT_WATCHLIST];
  } catch {
    return [...DEFAULT_WATCHLIST];
  }
}

/** 写入自选；存储不可用时只影响持久化，界面继续用内存里的列表。 */
export function writeWatchlist(value: readonly string[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      WATCHLIST_STORAGE_KEY,
      JSON.stringify(normalizeWatchlist(value)),
    );
    window.dispatchEvent(new Event('deskling:watchlist-changed'));
  } catch {
    /* 无痕模式或存储被禁用 */
  }
}
