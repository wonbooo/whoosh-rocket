import { MARKET_CATALOG } from './catalog';

/** 全球自选按常用目录里的分类分组；不在目录里的归到「其他」。 */
export function globalGroup(symbol: string): string {
  return MARKET_CATALOG.find((item) => item.symbol === symbol)?.group ?? '其他';
}

export function readGroup(key: string): string {
  try {
    return localStorage.getItem(key) || '全部';
  } catch {
    return '全部';
  }
}

export function writeGroup(key: string, group: string): void {
  try {
    localStorage.setItem(key, group);
  } catch {
    /* 存储不可用时只影响下次默认分组 */
  }
}
