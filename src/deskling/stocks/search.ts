import { invoke } from '@tauri-apps/api/core';
import type { StockEntry } from './model';

const isTauri =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** 按名称/代码搜索 A 股；搜索接口没有 CORS，桌面版走 Rust 代理。 */
export async function searchStocks(query: string): Promise<StockEntry[]> {
  if (!isTauri) throw new Error('浏览器预览只能按代码添加；桌面版可按名称搜索');
  const items = await invoke<StockEntry[]>('stock_search', { query });
  return Array.isArray(items) ? items : [];
}
