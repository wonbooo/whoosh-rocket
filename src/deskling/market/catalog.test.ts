import { expect, test } from 'vitest';
import { MARKET_CATALOG, searchCatalog } from './catalog';

test('catalog covers common instruments without duplicates', () => {
  expect(new Set(MARKET_CATALOG.map((item) => item.symbol)).size).toBe(
    MARKET_CATALOG.length,
  );
  expect(MARKET_CATALOG[0]?.symbol).toBe('XAUUSD');
});

test('finds gold by Chinese, English and code', () => {
  expect(searchCatalog('黄金')[0]?.symbol).toBe('XAUUSD');
  expect(searchCatalog('金价')[0]?.symbol).toBe('XAUUSD');
  expect(searchCatalog('gold')[0]?.symbol).toBe('XAUUSD');
  expect(searchCatalog('xauusd')[0]?.symbol).toBe('XAUUSD');
});

test('filters energy and crypto', () => {
  const oil = searchCatalog('原油').map((item) => item.symbol);
  expect(oil).toContain('USOIL');
  expect(oil).toContain('UKOIL');
  expect(searchCatalog('比特币')[0]?.symbol).toBe('BTCUSD');
  expect(searchCatalog('btc')[0]?.symbol).toBe('BTCUSD');
});

test('handles Chinese names and aliases', () => {
  expect(searchCatalog('美元')[0]?.symbol).toBe('DXY');
  expect(searchCatalog('纳指')[0]?.symbol).toBe('USTEC');
  expect(searchCatalog('白银')[0]?.symbol).toBe('XAGUSD');
});

test('empty query lists everything and unknown query lists nothing', () => {
  expect(searchCatalog('')).toHaveLength(MARKET_CATALOG.length);
  expect(searchCatalog('zzzzzz')).toEqual([]);
});
