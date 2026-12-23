/** 股票基础模型：A 股 / ETF / 指数 / 港股 / 美股，以及腾讯代码和东财 secid。 */
export type StockMarket = 'SH' | 'SZ' | 'BJ' | 'HK' | 'US';
export type StockKind = 'stock' | 'etf' | 'index' | 'bond' | 'hk' | 'us';
export type StockCurrency = 'CNY' | 'HKD' | 'USD';

export type StockEntry = {
  /** 腾讯代码：sh600519 / sz000001 / bj920870 / hk00700 / usAAPL。 */
  symbol: string;
  code: string;
  market: StockMarket;
  /** 搜索带回来的名称；直接填代码时为空，等报价回来再显示。 */
  name: string;
  kind: StockKind;
  /** 东方财富 secid：1.600519 / 0.000001 / 116.00700 / 105.AAPL。 */
  secid: string;
  currency: StockCurrency;
};

const A_PATTERN = /^(sh|sz|bj)\d{6}$/;
const HK_PATTERN = /^hk\d{5}$/;
const US_PATTERN = /^us[A-Za-z0-9.]+$/;

/** 按 6 位代码推断 A 股交易所；只覆盖常见号段。 */
export function inferMarket(code: string): StockMarket | null {
  if (!/^\d{6}$/.test(code)) return null;
  if (code.startsWith('6')) return 'SH';
  if (code.startsWith('0') || code.startsWith('3')) return 'SZ';
  if (code.startsWith('92') || code.startsWith('4') || code.startsWith('8'))
    return 'BJ';
  return null;
}

export function stockSymbol(market: StockMarket, code: string): string {
  if (market === 'US') return `us${code.toUpperCase()}`;
  return `${market.toLowerCase()}${code}`;
}

export function aShareSecid(market: StockMarket, code: string): string {
  return `${market === 'SH' ? 1 : 0}.${code}`;
}

export function currencyOf(market: StockMarket): StockCurrency {
  if (market === 'HK') return 'HKD';
  if (market === 'US') return 'USD';
  return 'CNY';
}

function validSecid(value: unknown): string | null {
  return typeof value === 'string' && /^\d+\.[A-Za-z0-9.]+$/.test(value.trim())
    ? value.trim()
    : null;
}

function parseName(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 32) : '';
}

/** 只接受合法条目，并给旧数据补齐 kind/secid/currency。 */
export function parseStockEntry(value: unknown): StockEntry | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const symbol =
    typeof raw.symbol === 'string' ? raw.symbol.trim().toLowerCase() : '';
  const name = parseName(raw.name);
  if (A_PATTERN.test(symbol)) {
    const market = symbol.slice(0, 2).toUpperCase() as StockMarket;
    const code = symbol.slice(2);
    const kind =
      raw.kind === 'etf' ||
      raw.kind === 'index' ||
      raw.kind === 'bond' ||
      raw.kind === 'stock'
        ? raw.kind
        : 'stock';
    return {
      symbol,
      code,
      market,
      name,
      kind,
      secid: validSecid(raw.secid) ?? aShareSecid(market, code),
      currency: 'CNY',
    };
  }
  if (HK_PATTERN.test(symbol)) {
    const code = symbol.slice(2);
    return {
      symbol,
      code,
      market: 'HK',
      name,
      kind: 'hk',
      secid: validSecid(raw.secid) ?? `116.${code}`,
      currency: 'HKD',
    };
  }
  if (US_PATTERN.test(symbol)) {
    const code = symbol.slice(2).toUpperCase();
    return {
      symbol: `us${code}`,
      code,
      market: 'US',
      name,
      kind: 'us',
      secid: validSecid(raw.secid) ?? `105.${code}`,
      currency: 'USD',
    };
  }
  return null;
}

/** 把用户输入的 600519 / sh600519 / 00700 / hk00700 / usAAPL 变成自选条目。 */
export function entryFromInput(raw: string): StockEntry | null {
  const text = raw.trim().toLowerCase();
  if (A_PATTERN.test(text) || HK_PATTERN.test(text) || US_PATTERN.test(text)) {
    return parseStockEntry({ symbol: text, name: '' });
  }
  if (/^\d{6}$/.test(text)) {
    const market = inferMarket(text);
    if (!market) return null;
    return parseStockEntry({ symbol: stockSymbol(market, text), name: '' });
  }
  if (/^\d{5}$/.test(text)) {
    return parseStockEntry({ symbol: `hk${text}`, name: '' });
  }
  return null;
}
