import { describe, expect, test } from 'vitest';
import { alphaOf } from './chroma';

describe('alphaOf（HSV 绿幕判定）', () => {
  test('纯绿完全透明', () => {
    expect(alphaOf(0, 255, 0)).toBe(0);
    expect(alphaOf(10, 250, 10)).toBe(0);
  });

  test('蓝、红、青、白保留', () => {
    expect(alphaOf(0, 0, 255)).toBe(255);
    expect(alphaOf(255, 0, 0)).toBe(255);
    expect(alphaOf(0, 255, 255)).toBe(255);
    expect(alphaOf(255, 255, 255)).toBe(255);
  });

  test('太暗或不够饱和的绿色保留', () => {
    expect(alphaOf(0, 20, 0)).toBe(255);
    expect(alphaOf(230, 255, 230)).toBe(255);
  });

  test('色相边界羽化：64° 附近保留，67° 附近半透明', () => {
    expect(alphaOf(238, 255, 0)).toBe(255);
    const feathered = alphaOf(225, 255, 0);
    expect(feathered).toBeGreaterThan(0);
    expect(feathered).toBeLessThan(255);
  });
});
