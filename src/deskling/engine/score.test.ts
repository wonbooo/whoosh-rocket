import { describe, expect, test } from 'vitest';
import { clickScore, SCORE_MIN_SPEED } from './score';

describe('clickScore', () => {
  test('基准体型下每 100 px/s 记 1 分', () => {
    expect(clickScore(1000, 462)).toBe(10);
  });

  test('越快分越高', () => {
    expect(clickScore(2400, 360)).toBeGreaterThan(clickScore(800, 360));
  });

  test('体型越小分越高', () => {
    expect(clickScore(1200, 240)).toBeGreaterThan(clickScore(1200, 480));
  });

  test('速度或体型不合法时为零', () => {
    expect(clickScore(0, 360)).toBe(0);
    expect(clickScore(1200, 0)).toBe(0);
    expect(clickScore(-10, 360)).toBe(0);
    expect(clickScore(1200, -1)).toBe(0);
  });

  test('刚达标也至少记 1 分', () => {
    expect(clickScore(SCORE_MIN_SPEED, 800)).toBeGreaterThanOrEqual(1);
  });
});
