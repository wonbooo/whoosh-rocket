import { parseStockEntry, type StockEntry } from './model';

export const MAX_STOCKS = 12;

export const STOCK_WATCHLIST_STORAGE_KEY = 'deskling.stocks.watchlist';

/** 第一次打开时给一只最有辨识度的 A 股，方便马上看到效果。 */
export const DEFAULT_STOCKS: StockEntry[] = [
  {
    symbol: 'sh600519',
    code: '600519',
    market: 'SH',
    name: '贵州茅台',
    kind: 'stock',
    secid: '1.600519',
    currency: 'CNY',
  },
];

/** 去重、过滤非法条目、限制数量；传入非数组时返回空列表。 */
export function normalizeStockWatchlist(value: unknown): StockEntry[] {
  if (!Array.isArray(value)) return [];
  const out: StockEntry[] = [];
  for (const item of value) {
    const entry = parseStockEntry(item);
    if (!entry || out.some((existing) => existing.symbol === entry.symbol))
      continue;
    out.push(entry);
    if (out.length >= MAX_STOCKS) break;
  }
  return out;
}

export function readStockWatchlist(): StockEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [...DEFAULT_STOCKS];
    const raw = localStorage.getItem(STOCK_WATCHLIST_STORAGE_KEY);
    if (raw === null) return [...DEFAULT_STOCKS];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? normalizeStockWatchlist(parsed)
      : [...DEFAULT_STOCKS];
  } catch {
    return [...DEFAULT_STOCKS];
  }
}

export function writeStockWatchlist(value: readonly StockEntry[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      STOCK_WATCHLIST_STORAGE_KEY,
      JSON.stringify(normalizeStockWatchlist(value)),
    );
    window.dispatchEvent(new Event('deskling:watchlist-changed'));
  } catch {
    /* 无痕模式或存储被禁用 */
  }
}
