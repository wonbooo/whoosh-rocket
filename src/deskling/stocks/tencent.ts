import type { StockEntry, StockMarket } from './model';

const QUOTE_URL = 'https://qt.gtimg.cn/q=';
const KLINE_URL = 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=';
const MINUTE_KLINE_URL =
  'https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=';
const EASTMONEY_HOSTS = [
  'https://82.push2.eastmoney.com',
  'https://push2.eastmoney.com',
  'https://push2delay.eastmoney.com',
];
const EASTMONEY_KLINE_HOSTS = [
  'https://push2his.eastmoney.com',
  'https://push2.eastmoney.com',
];
const EASTMONEY_UT = 'fa5fd1943c7b386f172d6893dbfba10b';

/** 上证指数用来判断全市场是不是交易日；它只做时钟，不显示。 */
export const MARKET_CLOCK_SYMBOL = 'sh000001';

const MARKET_CLOCK_ENTRY: StockEntry = {
  symbol: MARKET_CLOCK_SYMBOL,
  code: '000001',
  market: 'SH',
  name: '上证指数',
  kind: 'index',
  secid: '1.000001',
  currency: 'CNY',
};

export type KlinePeriod = 'day' | 'week' | 'month' | 'm5' | 'm15' | 'm60';

export type StockQuote = {
  symbol: string;
  code: string;
  name: string;
  market: StockMarket;
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  change: number;
  changePercent: number;
  /** 成交量，单位随市场（A股价通常为手，港美股为股）。 */
  volume: number;
  /** 成交额，单位随市场货币。 */
  amount: number;
  /** 行情日期 YYYY-MM-DD（北京时间）。 */
  date: string;
  /** 行情时间 HH:mm:ss。 */
  time: string;
  source: 'tencent' | 'eastmoney';
};

export type StockBar = {
  date: string;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
  amount: number;
};

function numberText(value: unknown): number {
  if (value === null || value === undefined || value === '' || value === '-')
    return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseStamp(raw: string): { date: string; time: string } {
  if (/^\d{14}$/.test(raw)) {
    return {
      date: `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`,
      time: `${raw.slice(8, 10)}:${raw.slice(10, 12)}:${raw.slice(12, 14)}`,
    };
  }
  const match =
    /^(\d{4})[/-](\d{2})[/-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw);
  if (!match) return { date: '', time: '' };
  return {
    date: `${match[1]}-${match[2]}-${match[3]}`,
    time: `${match[4]}:${match[5]}:${match[6]}`,
  };
}

function beijingStamp(epochSeconds: number): { date: string; time: string } {
  if (!Number.isFinite(epochSeconds) || epochSeconds <= 0)
    return { date: '', time: '' };
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(epochSeconds * 1000));
  const get = (type: string): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}:${get('second')}`,
  };
}

function marketOf(symbol: string): StockMarket | null {
  const prefix = symbol.slice(0, 2).toLowerCase();
  if (prefix === 'sh') return 'SH';
  if (prefix === 'sz') return 'SZ';
  if (prefix === 'bj') return 'BJ';
  if (prefix === 'hk') return 'HK';
  if (prefix === 'us') return 'US';
  return null;
}

/** 解析腾讯 `v_sh600519="..."` 里的一段；A 股/港美股字段布局不同。 */
export function parseTencentQuote(
  symbol: string,
  fields: readonly string[],
): StockQuote | null {
  const market = marketOf(symbol);
  if (!market || fields.length < 36) return null;
  const stamp = parseStamp(fields[30] ?? '');
  const isA = market === 'SH' || market === 'SZ' || market === 'BJ';
  const payload = (fields[35] ?? '').split('/');
  const amount = isA
    ? payload.length >= 3
      ? numberText(payload[2])
      : numberText(fields[37]) * 10000
    : numberText(fields[37]);
  const code =
    market === 'US'
      ? (fields[2] ?? '').split('.')[0] || symbol.slice(2)
      : (fields[2] ?? symbol.slice(2));
  return {
    symbol,
    code,
    name: fields[1] ?? '',
    market,
    price: numberText(fields[3]),
    prevClose: numberText(fields[4]),
    open: numberText(fields[5]),
    high: numberText(fields[33]),
    low: numberText(fields[34]),
    change: numberText(fields[31]),
    changePercent: numberText(fields[32]),
    volume: numberText(fields[36] || fields[6]),
    amount,
    date: stamp.date,
    time: stamp.time,
    source: 'tencent',
  };
}

export function parseTencentQuotes(text: string): Record<string, StockQuote> {
  const quotes: Record<string, StockQuote> = {};
  const pattern = /v_([a-z]{2}[A-Za-z0-9.]+)="([^"]*)"/g;
  for (const match of text.matchAll(pattern)) {
    const symbol = match[1];
    const raw = match[2];
    if (!symbol || raw === undefined) continue;
    const quote = parseTencentQuote(symbol.toLowerCase(), raw.split('~'));
    if (quote) quotes[quote.symbol] = quote;
  }
  return quotes;
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error(`行情请求失败（HTTP ${response.status}）`);
  return response.json();
}

async function eastmoneyJson(
  path: string,
  signal?: AbortSignal,
): Promise<unknown> {
  let lastError: unknown = null;
  for (const host of EASTMONEY_HOSTS) {
    try {
      return await fetchJson(`${host}${path}`, signal);
    } catch (reason) {
      lastError = reason;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('东财行情请求失败');
}

function parseEastmoneyQuote(
  entry: StockEntry,
  body: unknown,
): StockQuote | null {
  if (!body || typeof body !== 'object') return null;
  const data = (body as { data?: unknown }).data;
  if (!data || typeof data !== 'object') return null;
  const row = data as Record<string, unknown>;
  const price = numberText(row.f43);
  if (price <= 0) return null;
  const stamp = beijingStamp(numberText(row.f86));
  return {
    symbol: entry.symbol,
    code: entry.code,
    name: typeof row.f58 === 'string' ? row.f58 : entry.name,
    market: entry.market,
    price,
    prevClose: numberText(row.f60),
    open: numberText(row.f46),
    high: numberText(row.f44),
    low: numberText(row.f45),
    change: numberText(row.f169),
    changePercent: numberText(row.f170),
    volume: numberText(row.f47),
    amount: numberText(row.f48),
    date: stamp.date,
    time: stamp.time,
    source: 'eastmoney',
  };
}

async function fetchEastmoneyQuote(
  entry: StockEntry,
  signal?: AbortSignal,
): Promise<StockQuote | null> {
  try {
    const body = await eastmoneyJson(
      `/api/qt/stock/get?fltt=2&invt=2&secid=${encodeURIComponent(entry.secid)}&fields=f43,f44,f45,f46,f47,f48,f57,f58,f60,f86,f169,f170`,
      signal,
    );
    return parseEastmoneyQuote(entry, body);
  } catch {
    return null;
  }
}

/**
 * 一次批量取自选股报价。腾讯优先；某只股票缺失或整批失败时用东财逐只兜底。
 * 无论自选里有没有上证指数，都额外带上它，用来识别节假日/休市。
 */
export async function fetchStockQuotes(
  entries: readonly StockEntry[],
  signal?: AbortSignal,
): Promise<Record<string, StockQuote>> {
  if (entries.length === 0) return {};
  const list = [...entries];
  if (!list.some((entry) => entry.symbol === MARKET_CLOCK_SYMBOL)) {
    list.push(MARKET_CLOCK_ENTRY);
  }
  const quotes: Record<string, StockQuote> = {};
  let tencentFailed = false;
  try {
    const text = new TextDecoder('gbk').decode(
      await (
        await fetch(
          `${QUOTE_URL}${list.map((entry) => entry.symbol).join(',')}`,
          {
            signal,
            cache: 'no-store',
          },
        )
      ).arrayBuffer(),
    );
    Object.assign(quotes, parseTencentQuotes(text));
  } catch {
    tencentFailed = true;
  }
  const missing = list.filter((entry) => !quotes[entry.symbol]);
  if (tencentFailed || missing.length > 0) {
    const fallback = await Promise.all(
      (tencentFailed ? list : missing).map((entry) =>
        fetchEastmoneyQuote(entry, signal),
      ),
    );
    for (const quote of fallback) {
      if (quote) quotes[quote.symbol] = quote;
    }
  }
  if (Object.keys(quotes).length === 0)
    throw new Error('行情请求失败（腾讯和东财都没有数据）');
  return quotes;
}

function klineKey(period: KlinePeriod): string[] {
  if (period === 'm5' || period === 'm15' || period === 'm60') return [period];
  if (period === 'week') return ['qfqweek', 'week'];
  if (period === 'month') return ['qfqmonth', 'month'];
  return ['qfqday', 'day'];
}

function barDate(raw: string): string {
  if (/^\d{12}$/.test(raw)) {
    return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)} ${raw.slice(8, 10)}:${raw.slice(10, 12)}`;
  }
  return raw;
}

export function parseKlineBody(
  body: unknown,
  symbol: string,
  period: KlinePeriod = 'day',
): StockBar[] {
  if (!body || typeof body !== 'object') return [];
  const data = (body as { data?: unknown }).data;
  if (!data || typeof data !== 'object') return [];
  const node = (data as Record<string, unknown>)[symbol];
  if (!node || typeof node !== 'object') return [];
  const record = node as Record<string, unknown>;
  let rows: unknown = null;
  for (const key of klineKey(period)) {
    if (Array.isArray(record[key])) {
      rows = record[key];
      break;
    }
  }
  if (!Array.isArray(rows)) return [];
  const minute = period === 'm5' || period === 'm15' || period === 'm60';
  const bars: StockBar[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const date = typeof row[0] === 'string' ? barDate(row[0]) : '';
    const close = numberText(row[2]);
    if (!date || close <= 0) continue;
    bars.push({
      date,
      open: numberText(row[1]),
      close,
      high: numberText(row[3]),
      low: numberText(row[4]),
      volume: numberText(row[5]),
      amount: minute ? 0 : numberText(row[6]),
    });
  }
  bars.sort((left, right) => left.date.localeCompare(right.date));
  return bars;
}

function eastmoneyKlt(period: KlinePeriod): number {
  if (period === 'm5') return 5;
  if (period === 'm15') return 15;
  if (period === 'm60') return 60;
  if (period === 'week') return 102;
  if (period === 'month') return 103;
  return 101;
}

function beginDate(period: KlinePeriod): string {
  const date = new Date();
  const days =
    period === 'm5' || period === 'm15' || period === 'm60'
      ? 30
      : period === 'day'
        ? 500
        : period === 'week'
          ? 1400
          : 4000;
  date.setDate(date.getDate() - days);
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

async function fetchEastmoneyKline(
  entry: StockEntry,
  period: KlinePeriod,
  count: number,
  signal?: AbortSignal,
): Promise<StockBar[]> {
  const query = new URLSearchParams({
    cb: '',
    secid: entry.secid,
    ut: EASTMONEY_UT,
    fields1: 'f1,f2,f3,f4,f5,f6',
    fields2: 'f51,f52,f53,f54,f55,f56,f57,f58',
    klt: String(eastmoneyKlt(period)),
    fqt: '1',
    beg: beginDate(period),
    end: '20500101',
    lmt: '1000',
  });
  let lastError: unknown = null;
  for (const host of EASTMONEY_KLINE_HOSTS) {
    try {
      const body = await fetchJson(
        `${host}/api/qt/stock/kline/get?${query.toString()}`,
        signal,
      );
      const data = (body as { data?: unknown }).data;
      if (!data || typeof data !== 'object') continue;
      const rows = (data as Record<string, unknown>).klines;
      if (!Array.isArray(rows)) continue;
      const bars: StockBar[] = [];
      for (const row of rows) {
        if (typeof row !== 'string') continue;
        const parts = row.split(',');
        if (parts.length < 6) continue;
        const close = numberText(parts[2]);
        if (!parts[0] || close <= 0) continue;
        bars.push({
          date: parts[0],
          open: numberText(parts[1]),
          close,
          high: numberText(parts[3]),
          low: numberText(parts[4]),
          volume: numberText(parts[5]),
          amount: numberText(parts[6]),
        });
      }
      return bars.slice(-count);
    } catch (reason) {
      lastError = reason;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('K 线请求失败');
}

/** 取最近 `count` 根 K 线；美股走东财，其余腾讯优先、东财兜底。 */
export async function fetchStockKline(
  entry: StockEntry,
  period: KlinePeriod,
  count: number,
  signal?: AbortSignal,
): Promise<StockBar[]> {
  const minute = period === 'm5' || period === 'm15' || period === 'm60';
  if (entry.market !== 'US') {
    try {
      const body = await fetchJson(
        minute
          ? `${MINUTE_KLINE_URL}${entry.symbol},${period},,,${count}`
          : `${KLINE_URL}${entry.symbol},${period},,,${count},qfq`,
        signal,
      );
      const bars = parseKlineBody(body, entry.symbol, period);
      if (bars.length > 0) return bars.slice(-count);
    } catch {
      /* 腾讯失败时走东财 */
    }
  }
  return fetchEastmoneyKline(entry, period, count, signal);
}
