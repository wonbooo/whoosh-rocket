import { afterEach, expect, test } from 'vitest';
import {
  changeTone,
  fetchQuotes,
  formatAge,
  formatChange,
  formatPrice,
  formatSpread,
  type MarketQuote,
  statusLabel,
} from './biquote';
import { isSymbol, MAX_WATCHLIST, normalizeWatchlist } from './watchlist';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('watchlist keeps valid symbols, uppercases and dedupes', () => {
  expect(
    normalizeWatchlist([' xauusd ', 'XAUUSD', 'bad symbol', '', 'xagusd_hkn']),
  ).toEqual(['XAUUSD', 'XAGUSD_HKN']);
});

test('watchlist drops non-strings and caps the length', () => {
  const many = Array.from(
    { length: MAX_WATCHLIST + 5 },
    (_, index) => `SYM${index}`,
  );
  expect(normalizeWatchlist([...many, 42, null])).toHaveLength(MAX_WATCHLIST);
  expect(normalizeWatchlist('XAUUSD')).toEqual([]);
});

test('symbol input detection follows the watchlist rules', () => {
  expect(isSymbol('xauusd')).toBe(true);
  expect(isSymbol('US500_X100')).toBe(true);
  expect(isSymbol('黄金')).toBe(false);
  expect(isSymbol('a')).toBe(false);
});

test('prices use sensible digits per magnitude', () => {
  expect(formatPrice(3645.1275)).toBe('3645.13');
  expect(formatPrice(30.1234)).toBe('30.123');
  expect(formatPrice(1.16789)).toBe('1.16789');
  expect(formatPrice(0)).toBe('—');
  expect(formatPrice(Number.NaN)).toBe('—');
});

test('changes include sign and tone', () => {
  expect(formatChange(1.234)).toBe('+1.23%');
  expect(formatChange(-0.5)).toBe('-0.50%');
  expect(changeTone(1.2)).toBe('up');
  expect(changeTone(-1.2)).toBe('down');
  expect(changeTone(0)).toBe('flat');
});

test('spreads keep their small precision without trailing noise', () => {
  expect(formatSpread(0.139)).toBe('0.139');
  expect(formatSpread(0.008)).toBe('0.008');
  expect(formatSpread(0.00006)).toBe('0.00006');
  expect(formatSpread(0)).toBe('—');
});

test('ages and status labels are human readable', () => {
  expect(formatAge(0)).toBe('刚刚');
  expect(formatAge(90)).toBe('1 分');
  expect(formatAge(7200)).toBe('2 小时');
  const base: MarketQuote = {
    symbol: 'XAUUSD',
    description: 'Gold vs US Dollar',
    bid: 1,
    ask: 2,
    mid: 1.5,
    spread: 1,
    high: 2,
    low: 1,
    dayDiffPercent: 0.5,
    direction: 'UP',
    timestamp: '',
    marketState: 'open',
    stale: false,
    quoteAgeSeconds: 0,
  };
  expect(statusLabel(base)).toBe('');
  expect(statusLabel({ ...base, stale: true, quoteAgeSeconds: 300 })).toBe(
    '延迟 5 分',
  );
  expect(statusLabel({ ...base, marketState: 'closed' })).toBe('休市');
});

test('fetchQuotes repeats the symbols parameter and maps ticks', async () => {
  let requested = '';
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requested = String(input);
    return new Response(
      JSON.stringify({
        XAUUSD: {
          symbol: 'XAUUSD',
          description: 'Gold vs US Dollar',
          bid: 3645.05,
          ask: 3645.19,
          mid: 3645.12,
          spread: 0.14,
          high: 3704.75,
          low: 3640.27,
          dayDiffPercent: -0.24,
          direction: 'DOWN',
          timestamp: '2026-11-30T13:15:18Z',
          marketState: 'open',
          stale: false,
          quoteAgeSeconds: 1,
        },
        NOQUOTE: { symbol: 'NOQUOTE', mid: 0 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;

  const quotes = await fetchQuotes(['XAUUSD', 'XAGUSD']);
  expect(requested).toContain('symbols=XAUUSD&symbols=XAGUSD');
  expect(Object.keys(quotes)).toEqual(['XAUUSD']);
  expect(quotes.XAUUSD?.mid).toBe(3645.12);
  expect(quotes.XAUUSD?.marketState).toBe('open');
});
