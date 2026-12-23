import { describe, expect, test } from 'vitest';
import {
  SLINGSHOT_DOUBLE_MS,
  slingshotPower,
  slingshotVelocity,
} from './slingshot';

describe('slingshotPower', () => {
  test('一倍力度 = 宠物宽 × 0.6', () => {
    expect(slingshotPower(300, 500)).toBeCloseTo(1, 6);
  });

  test('拉距越大力度越大', () => {
    expect(slingshotPower(400, 500)).toBeGreaterThan(slingshotPower(200, 500));
  });

  test('零拉距或非法尺寸为零', () => {
    expect(slingshotPower(0, 500)).toBe(0);
    expect(slingshotPower(300, 0)).toBe(0);
  });
});

describe('slingshotVelocity', () => {
  test('向下拉 → 向上弹', () => {
    const v = slingshotVelocity(0, 300, 500);
    expect(v.vx).toBeCloseTo(0, 6);
    expect(v.vy).toBeLessThan(0);
  });

  test('向右拉 → 向左弹', () => {
    const v = slingshotVelocity(300, 0, 500);
    expect(v.vx).toBeLessThan(0);
    expect(v.vy).toBeCloseTo(0, 6);
  });

  test('向左拉 → 向右弹', () => {
    const v = slingshotVelocity(-300, 0, 500);
    expect(v.vx).toBeGreaterThan(0);
  });

  test('无拉距没有速度', () => {
    expect(slingshotVelocity(0, 0, 500)).toEqual({
      vx: 0,
      vy: 0,
      power: 0,
      dist: 0,
    });
  });

  test('双击窗口足够短，避免普通连点触发', () => {
    expect(SLINGSHOT_DOUBLE_MS).toBeLessThanOrEqual(250);
  });
});
