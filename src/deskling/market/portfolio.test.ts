import { expect, test } from 'vitest';
import {
  sumCurrency,
  sumDayPnl,
  sumPnl,
  toCny,
  valuePosition,
} from './portfolio';
import { normalizePositions, type Position } from './positions';

const position: Position = {
  id: 'p1',
  name: '贵州茅台',
  source: 'stock',
  symbol: 'sh600519',
  quantity: 10,
  cost: 1400,
  currency: 'CNY',
};

test('values a position and its pnl', () => {
  const view = valuePosition(position, 1500, 1480);
  expect(view.quoted).toBe(true);
  expect(view.marketValue).toBe(15000);
  expect(view.costValue).toBe(14000);
  expect(view.pnl).toBe(1000);
  expect(view.pnlPercent).toBeCloseTo(7.1428, 3);
  expect(view.dayPnl).toBe(200);
  expect(valuePosition(position, 0, 0).quoted).toBe(false);
});

test('sums by currency and converts to CNY', () => {
  const views = [
    valuePosition(position, 1500, 1480),
    valuePosition({ ...position, id: 'p2', currency: 'USD' }, 200, 198),
  ];
  expect(sumCurrency(views)).toEqual({ CNY: 15000, HKD: 0, USD: 2000 });
  expect(sumPnl(views)).toEqual({ CNY: 1000, HKD: 0, USD: -12000 });
  expect(sumDayPnl(views)).toEqual({ CNY: 200, HKD: 0, USD: 20 });
  expect(toCny(100, 'USD', 7.2, 7.8)).toBe(720);
  expect(toCny(780, 'HKD', 7.2, 7.8)).toBeCloseTo(720, 6);
  expect(toCny(100, 'USD', 0, 0)).toBeNull();
});

test('normalizes positions and drops invalid entries', () => {
  const positions = normalizePositions([
    position,
    { ...position, id: 'p1' },
    { ...position, id: 'bad', quantity: 0 },
    { ...position, id: 'p2', source: 'nope' },
  ]);
  expect(positions.map((item) => item.id)).toEqual(['p1']);
});
