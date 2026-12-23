import { expect, test } from 'vitest';
import {
  formatAmount,
  formatStockPercent,
  formatStockPrice,
  stockTone,
} from './format';
import { entryFromInput, parseStockEntry } from './model';
import {
  marketSession,
  stockSession,
  todayInMarket,
  todayInShanghai,
} from './session';
import {
  barRange,
  movingAverage,
  sparkPoints,
  sparkRange,
  sparkTone,
} from './spark';
import {
  parseKlineBody,
  parseTencentQuote,
  parseTencentQuotes,
} from './tencent';
import { MAX_STOCKS, normalizeStockWatchlist } from './watchlist';

function fieldsWith(values: Record<number, string>): string[] {
  const fields = new Array<string>(88).fill('');
  for (const [index, value] of Object.entries(values)) {
    fields[Number(index)] = value;
  }
  return fields;
}

const maotaiFields = fieldsWith({
  1: '贵州茅台',
  2: '600519',
  3: '1465.50',
  4: '1472.36',
  5: '1465.00',
  6: '47754',
  30: '20261130161448',
  31: '-6.86',
  32: '-0.47',
  33: '1490.00',
  34: '1456.36',
  35: '1465.50/47754/7007969842',
  36: '47754',
  37: '700797',
});

test('parses a Tencent quote line', () => {
  const quote = parseTencentQuote('sh600519', maotaiFields);
  expect(quote).not.toBeNull();
  expect(quote?.name).toBe('贵州茅台');
  expect(quote?.price).toBe(1465.5);
  expect(quote?.prevClose).toBe(1472.36);
  expect(quote?.high).toBe(1490);
  expect(quote?.low).toBe(1456.36);
  expect(quote?.changePercent).toBe(-0.47);
  expect(quote?.amount).toBe(7007969842);
  expect(quote?.date).toBe('2026-11-30');
  expect(quote?.time).toBe('16:14:48');
});

test('parses multiple Tencent quote lines', () => {
  const text = `v_sh600519="${maotaiFields.join('~')}";\nv_pv_none_match="1";`;
  const quotes = parseTencentQuotes(text);
  expect(Object.keys(quotes)).toEqual(['sh600519']);
  expect(quotes.sh600519?.market).toBe('SH');
});

test('turns typed codes into Tencent symbols', () => {
  expect(entryFromInput('600519')?.symbol).toBe('sh600519');
  expect(entryFromInput('000001')?.symbol).toBe('sz000001');
  expect(entryFromInput('300750')?.symbol).toBe('sz300750');
  expect(entryFromInput('920870')?.symbol).toBe('bj920870');
  expect(entryFromInput('SH600519')?.symbol).toBe('sh600519');
  expect(entryFromInput('900001')).toBeNull();
  expect(entryFromInput('茅台')).toBeNull();
});

test('normalizes the stock watchlist', () => {
  const entries = normalizeStockWatchlist([
    { symbol: 'SH600519', code: '600519', market: 'SH', name: ' 贵州茅台 ' },
    { symbol: 'sh600519', code: '600519', market: 'SH', name: '重复' },
    { symbol: 'bad', code: '1', market: 'SH', name: '' },
    { symbol: 'bj920870', code: '920870', market: 'BJ', name: '恒进感应' },
  ]);
  expect(entries.map((entry) => entry.symbol)).toEqual([
    'sh600519',
    'bj920870',
  ]);
  expect(entries[0]?.name).toBe('贵州茅台');
  const many = Array.from({ length: MAX_STOCKS + 3 }, (_, index) => ({
    symbol: `sh${600000 + index}`,
    code: `${600000 + index}`,
    market: 'SH',
    name: '',
  }));
  expect(normalizeStockWatchlist(many)).toHaveLength(MAX_STOCKS);
});

test('formats prices, percents and amounts', () => {
  expect(formatStockPrice(1465.5)).toBe('1465.50');
  expect(formatStockPrice(0)).toBe('—');
  expect(formatStockPercent(-0.47)).toBe('-0.47%');
  expect(formatStockPercent(10)).toBe('+10.00%');
  expect(formatAmount(7007969842)).toBe('70.08 亿');
  expect(formatAmount(2077842937)).toBe('20.78 亿');
  expect(formatAmount(0)).toBe('—');
  expect(stockTone(1)).toBe('up');
  expect(stockTone(-1)).toBe('down');
  expect(stockTone(0)).toBe('flat');
});

test('knows the A-share sessions in Shanghai time', () => {
  expect(stockSession(new Date('2026-11-30T01:30:00Z'))).toEqual({
    open: true,
    label: '交易中',
  });
  expect(stockSession(new Date('2026-11-30T03:45:00Z')).label).toBe('午休');
  expect(stockSession(new Date('2026-11-30T01:20:00Z'))).toEqual({
    open: false,
    label: '集合竞价',
  });
  expect(stockSession(new Date('2026-11-30T05:00:00Z')).open).toBe(true);
  expect(stockSession(new Date('2026-11-30T07:30:00Z')).label).toBe('已收盘');
  expect(stockSession(new Date('2026-11-30T00:00:00Z')).label).toBe('未开盘');
  expect(stockSession(new Date('2026-11-28T02:00:00Z')).label).toBe('休市');
  expect(todayInShanghai(new Date('2026-11-30T17:00:00Z'))).toBe('2026-12-01');
});

test('parses Tencent kline into oldest-first bars', () => {
  const body = {
    data: {
      sh600519: {
        qfqday: [
          ['2026-11-27', '1470.00', '1469.00', '1473.00', '1456.00', '32408'],
          ['2026-11-26', '1458.00', '1474.84', '1480.00', '1447.00', '46674'],
        ],
      },
    },
  };
  const bars = parseKlineBody(body, 'sh600519');
  expect(bars.map((bar) => bar.date)).toEqual(['2026-11-26', '2026-11-27']);
  expect(bars[0]?.close).toBe(1474.84);
  expect(bars[1]?.open).toBe(1470);
  expect(bars[1]?.volume).toBe(32408);
  expect(
    parseKlineBody(
      { data: { sh600519: { day: [['2026-11-27', '1', '2', '3', '1']] } } },
      'sh600519',
    ),
  ).toHaveLength(1);
  expect(parseKlineBody({ data: {} }, 'sh600519')).toEqual([]);
});

test('maps closes into the sparkline viewbox', () => {
  const bars = [10, 20, 15].map((close, index) => ({
    date: `2026-11-2${index}`,
    open: close,
    close,
    high: close,
    low: close,
    volume: 0,
    amount: 0,
  }));
  const points = sparkPoints(bars, 100, 28)
    .split(' ')
    .map((point) => point.split(',').map(Number));
  expect(points).toHaveLength(3);
  expect(points[0]?.[0]).toBe(0);
  expect(points[2]?.[0]).toBe(100);
  for (const [, y] of points) expect(y).toBeGreaterThanOrEqual(0);
  for (const [, y] of points) expect(y).toBeLessThanOrEqual(28);
  expect(sparkRange(bars)).toEqual({ min: 10, max: 20, first: 10, last: 15 });
  expect(sparkTone(bars)).toBe('up');
  expect(sparkTone([...bars].reverse())).toBe('down');
  expect(sparkTone([])).toBe('flat');
  expect(sparkPoints([])).toBe('');
});

test('parses HK and US Tencent quote layouts', () => {
  const hk = fieldsWith({
    1: '腾讯控股',
    2: '00700',
    3: '356.000',
    4: '359.200',
    5: '0.000',
    30: '2026/12/01 09:16:01',
    31: '-3.200',
    32: '-0.89',
    33: '0',
    34: '0',
    36: '1383348',
    37: '496893604.560',
  });
  const hkQuote = parseTencentQuote('hk00700', hk);
  expect(hkQuote?.market).toBe('HK');
  expect(hkQuote?.price).toBe(356);
  expect(hkQuote?.date).toBe('2026-12-01');
  expect(hkQuote?.time).toBe('09:16:01');
  expect(hkQuote?.amount).toBe(496893604.56);

  const us = fieldsWith({
    1: '苹果',
    2: 'AAPL.OQ',
    3: '354.00',
    4: '358.54',
    5: '359.05',
    30: '2026-11-30 16:00:01',
    31: '-4.54',
    32: '-1.27',
    33: '359.44',
    34: '352.11',
    36: '62214861',
    37: '22050928193',
  });
  const usQuote = parseTencentQuote('usAAPL', us);
  expect(usQuote?.market).toBe('US');
  expect(usQuote?.code).toBe('AAPL');
  expect(usQuote?.high).toBe(359.44);
  expect(usQuote?.time).toBe('16:00:01');
});

test('builds HK/US entries and migrates old A-share data', () => {
  const old = parseStockEntry({ symbol: 'sh600519', name: '贵州茅台' });
  expect(old?.kind).toBe('stock');
  expect(old?.secid).toBe('1.600519');
  expect(old?.currency).toBe('CNY');
  expect(entryFromInput('00700')).toMatchObject({
    symbol: 'hk00700',
    market: 'HK',
    secid: '116.00700',
    currency: 'HKD',
  });
  expect(entryFromInput('usAAPL')).toMatchObject({
    symbol: 'usAAPL',
    market: 'US',
    secid: '105.AAPL',
    currency: 'USD',
  });
});

test('knows HK and US sessions', () => {
  expect(marketSession('HK', new Date('2026-12-01T02:00:00Z'))).toEqual({
    open: true,
    label: '交易中',
  });
  expect(marketSession('HK', new Date('2026-12-01T04:30:00Z')).label).toBe(
    '午休',
  );
  expect(marketSession('HK', new Date('2026-12-01T06:00:00Z')).open).toBe(true);
  expect(marketSession('HK', new Date('2026-12-01T09:00:00Z')).label).toBe(
    '已收盘',
  );
  expect(marketSession('US', new Date('2026-12-01T15:00:00Z'))).toEqual({
    open: true,
    label: '交易中',
  });
  expect(marketSession('US', new Date('2026-12-01T13:00:00Z')).label).toBe(
    '未开盘',
  );
  expect(marketSession('US', new Date('2026-12-01T21:00:00Z')).label).toBe(
    '已收盘',
  );
  expect(todayInMarket('US', new Date('2026-12-01T01:00:00Z'))).toBe(
    '2026-11-30',
  );
});

test('parses weekly kline and moving averages', () => {
  const body = {
    data: {
      sh600519: {
        qfqweek: [
          ['2026-11-20', '1450', '1485.75', '1489.09', '1423.9', '67229'],
          ['2026-11-27', '1475.35', '1439', '1478', '1428', '56976'],
        ],
      },
    },
  };
  const bars = parseKlineBody(body, 'sh600519', 'week');
  expect(bars.map((bar) => bar.date)).toEqual(['2026-11-20', '2026-11-27']);
  expect(bars[0]?.high).toBe(1489.09);
  expect(barRange(bars)).toEqual({ min: 1423.9, max: 1489.09 });
  const average = movingAverage(
    [1, 2, 3, 4, 5].map((close, index) => ({
      date: `2026-11-0${index + 1}`,
      open: close,
      close,
      high: close,
      low: close,
      volume: 0,
      amount: 0,
    })),
    3,
  );
  expect(average).toEqual([null, null, 2, 3, 4]);
});

test('parses minute kline timestamps', () => {
  const body = {
    data: {
      sh600519: {
        m5: [
          [
            '202612011020',
            '1457.86',
            '1460.15',
            '1460.99',
            '1457.86',
            '345.00',
            {},
            '0.28',
          ],
          [
            '202612011025',
            '1460.15',
            '1465.90',
            '1466.65',
            '1460.15',
            '427.00',
            {},
            '0.34',
          ],
        ],
      },
    },
  };
  const bars = parseKlineBody(body, 'sh600519', 'm5');
  expect(bars.map((bar) => bar.date)).toEqual([
    '2026-12-01 10:20',
    '2026-12-01 10:25',
  ]);
  expect(bars[1]?.close).toBe(1465.9);
  expect(bars[1]?.volume).toBe(427);
});
