import { expect, test } from 'vitest';
import { POPULAR_STOCKS, searchPopularStocks } from './popular';

test('lists popular stocks when the query is empty', () => {
  expect(searchPopularStocks('')).toHaveLength(POPULAR_STOCKS.length);
  expect(searchPopularStocks('')[0]?.symbol).toBe('sh600519');
});

test('finds stocks by Chinese name, code and pinyin', () => {
  expect(searchPopularStocks('茅台')[0]?.symbol).toBe('sh600519');
  expect(searchPopularStocks('600519')[0]?.symbol).toBe('sh600519');
  expect(searchPopularStocks('gzmt')[0]?.symbol).toBe('sh600519');
  const pingan = searchPopularStocks('平安').map((item) => item.symbol);
  expect(pingan).toContain('sz000001');
  expect(pingan).toContain('sh601318');
  expect(searchPopularStocks('920870')[0]?.symbol).toBe('bj920870');
});

test('unknown queries return nothing', () => {
  expect(searchPopularStocks('zzzzzz')).toEqual([]);
});

test('covers ETFs, indices, convertible bonds, HK and US stocks', () => {
  expect(searchPopularStocks('510300')[0]?.symbol).toBe('sh510300');
  expect(searchPopularStocks('沪深300')[0]?.symbol).toBe('sh000300');
  expect(searchPopularStocks('127045')[0]?.symbol).toBe('sz127045');
  expect(searchPopularStocks('腾讯')[0]?.symbol).toBe('hk00700');
  expect(searchPopularStocks('特斯拉')[0]?.symbol).toBe('usTSLA');
  expect(searchPopularStocks('AAPL')[0]?.symbol).toBe('usAAPL');
});
