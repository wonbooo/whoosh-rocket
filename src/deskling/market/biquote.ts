/** biquote.io 行情客户端：免费、无需 Key，批量取价与品种搜索。 */
import { normalizeWatchlist } from './watchlist';

const BASE = 'https://biquote.io';
const SEARCH_LIMIT = 12;

export type MarketDirection = 'UP' | 'DOWN' | 'FLAT';

export type MarketQuote = {
  symbol: string;
  description: string;
  bid: number;
  ask: number;
  /** 现价用 mid：这个数据源没有 last / volume。 */
  mid: number;
  spread: number;
  high: number;
  low: number;
  dayDiffPercent: number;
  direction: MarketDirection;
  timestamp: string;
  marketState: 'open' | 'closed';
  stale: boolean;
  quoteAgeSeconds: number;
};

export type MarketQuoteMap = Record<string, MarketQuote>;

export type Instrument = {
  name: string;
  description: string;
  type: string;
  exchange: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numberValue(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function textValue(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function parseQuote(symbol: string, value: unknown): MarketQuote | null {
  if (!isRecord(value)) return null;
  const mid = numberValue(value.mid);
  if (mid <= 0) return null;
  return {
    symbol: textValue(value.symbol) || symbol,
    description: textValue(value.description),
    bid: numberValue(value.bid),
    ask: numberValue(value.ask),
    mid,
    spread: numberValue(value.spread),
    high: numberValue(value.high),
    low: numberValue(value.low),
    dayDiffPercent: numberValue(value.dayDiffPercent),
    direction:
      value.direction === 'UP' || value.direction === 'DOWN'
        ? value.direction
        : 'FLAT',
    timestamp: textValue(value.timestamp),
    marketState: value.marketState === 'closed' ? 'closed' : 'open',
    stale: value.stale === true,
    quoteAgeSeconds: numberValue(value.quoteAgeSeconds),
  };
}

async function request(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok) {
    let detail = '';
    try {
      const body = (await response.json()) as unknown;
      if (isRecord(body) && typeof body.message === 'string')
        detail = `：${body.message}`;
    } catch {
      /* 错误响应不是 JSON 就只报状态码 */
    }
    throw new Error(`行情请求失败（HTTP ${response.status}）${detail}`);
  }
  return response.json();
}

/**
 * 批量取最新报价。symbols 参数必须重复传，逗号分隔会被当成一个品种。
 * 从未报过价的品种不会出现在返回对象里。
 */
export async function fetchQuotes(
  symbols: readonly string[],
  signal?: AbortSignal,
  rates = false,
): Promise<MarketQuoteMap> {
  const list = normalizeWatchlist(symbols);
  if (rates)
    for (const symbol of ['USDCNH', 'USDHKD'])
      if (!list.includes(symbol)) list.push(symbol);
  if (list.length === 0) return {};
  const query = list
    .map((symbol) => `symbols=${encodeURIComponent(symbol)}`)
    .join('&');
  const body = await request(`${BASE}/api/latest?${query}`, signal);
  if (!isRecord(body)) return {};
  const quotes: MarketQuoteMap = {};
  for (const [symbol, value] of Object.entries(body)) {
    const quote = parseQuote(symbol, value);
    if (quote) quotes[symbol] = quote;
  }
  return quotes;
}

/** 按名称/描述搜索品种，只返回有报价的（hasData），避免添加永远没价格的条目。 */
export async function searchInstruments(
  query: string,
  signal?: AbortSignal,
): Promise<Instrument[]> {
  const text = query.trim();
  if (!text) return [];
  const body = await request(
    `${BASE}/api/symbols/search?q=${encodeURIComponent(text)}&limit=${SEARCH_LIMIT}`,
    signal,
  );
  if (!Array.isArray(body)) return [];
  const seen = new Set<string>();
  const out: Instrument[] = [];
  for (const item of body) {
    if (!isRecord(item) || item.hasData !== true) continue;
    const name = textValue(item.name).toUpperCase();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({
      name,
      description: textValue(item.description),
      type: textValue(item.type),
      exchange: textValue(item.exchange),
    });
  }
  return out;
}

/** 价格小数位：黄金 2 位、白银 3 位、外汇 5 位，太长的报价只保留有效位数。 */
export function formatPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  const abs = Math.abs(value);
  const digits = abs >= 1000 ? 2 : abs >= 10 ? 3 : abs >= 1 ? 5 : 6;
  return value.toFixed(digits);
}

export function formatChange(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

/** 点差通常远小于价格，单独定小数位，避免黄金点差显示成 0.139000。 */
export function formatSpread(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  const digits = value >= 1 ? 2 : value >= 0.01 ? 3 : 5;
  return value.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
}

export function changeTone(value: number): 'up' | 'down' | 'flat' {
  if (value > 0.0001) return 'up';
  if (value < -0.0001) return 'down';
  return 'flat';
}

/** 休市/延迟时不要再把涨跌当成正在发生。 */
export function statusLabel(quote: MarketQuote): string {
  if (quote.marketState === 'closed') return '休市';
  if (quote.stale) return `延迟 ${formatAge(quote.quoteAgeSeconds)}`;
  return '';
}

export function formatAge(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 1) return '刚刚';
  if (seconds < 60) return `${Math.round(seconds)} 秒`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时`;
  return `${Math.floor(seconds / 86400)} 天`;
}

export function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('zh-CN', { hour12: false });
}
