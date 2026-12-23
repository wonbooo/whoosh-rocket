import { expect, test } from 'vitest';
import {
  type AlertRule,
  alertText,
  evaluateAlert,
  normalizeAlerts,
} from './alerts';

const base: AlertRule = {
  id: 'a1',
  source: 'global',
  symbol: 'XAUUSD',
  name: '黄金',
  kind: 'above',
  value: 3650,
  enabled: true,
  triggered: false,
  lastTriggeredAt: null,
};

test('evaluates price and percent conditions', () => {
  expect(evaluateAlert(base, 3651, 1)).toBe(true);
  expect(evaluateAlert(base, 3649, 1)).toBe(false);
  expect(evaluateAlert({ ...base, kind: 'below', value: 3600 }, 3599, 1)).toBe(
    true,
  );
  expect(evaluateAlert({ ...base, kind: 'changeUp', value: 5 }, 100, 5.1)).toBe(
    true,
  );
  expect(
    evaluateAlert({ ...base, kind: 'changeDown', value: 5 }, 100, -5.1),
  ).toBe(true);
  expect(
    evaluateAlert({ ...base, kind: 'changeDown', value: 5 }, 100, 5.1),
  ).toBe(false);
  expect(evaluateAlert(base, 0, 1)).toBe(false);
});

test('describes alert conditions', () => {
  expect(alertText(base)).toBe('≥ 3650');
  expect(alertText({ ...base, kind: 'below', value: 3600 })).toBe('≤ 3600');
  expect(alertText({ ...base, kind: 'changeUp', value: 5 })).toBe('涨幅 ≥ 5%');
  expect(alertText({ ...base, kind: 'changeDown', value: -5 })).toBe(
    '跌幅 ≥ 5%',
  );
});

test('normalizes stored alerts and drops invalid ones', () => {
  const rules = normalizeAlerts([
    base,
    { ...base, id: 'a1' },
    { ...base, id: 'a2', source: 'nope' },
    { ...base, id: 'a3', value: 0 },
    {
      id: 'a4',
      source: 'stock',
      symbol: 'sh600519',
      name: '贵州茅台',
      kind: 'changeDown',
      value: 5,
      enabled: false,
      triggered: true,
      lastTriggeredAt: 123,
    },
  ]);
  expect(rules.map((rule) => rule.id)).toEqual(['a1', 'a4']);
  expect(rules[1]?.enabled).toBe(false);
  expect(rules[1]?.triggered).toBe(true);
});
