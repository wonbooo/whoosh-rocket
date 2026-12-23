import { describe, expect, test } from 'vitest';
import { shakeVelocity, tiltGravity } from './sensors';

describe('tiltGravity', () => {
  test('水平时重力朝下', () => {
    const g = tiltGravity(0, 0, 1400);
    expect(g.x).toBeCloseTo(0, 6);
    expect(g.y).toBeCloseTo(1400, 6);
  });

  test('向右倾时重力向右', () => {
    expect(tiltGravity(0, 45, 1400).x).toBeGreaterThan(0);
  });

  test('向左倾时重力向左', () => {
    expect(tiltGravity(0, -45, 1400).x).toBeLessThan(0);
  });

  test('前倾时竖直分量减小', () => {
    expect(tiltGravity(60, 0, 1400).y).toBeLessThan(tiltGravity(0, 0, 1400).y);
  });
});

describe('shakeVelocity', () => {
  test('无方向时仍有速度', () => {
    expect(
      Math.hypot(shakeVelocity(0, 0, 1).vx, shakeVelocity(0, 0, 1).vy),
    ).toBeGreaterThan(0);
  });

  test('方向跟随加速度', () => {
    const v = shakeVelocity(10, 0, 1);
    expect(v.vx).toBeGreaterThan(0);
    expect(Math.abs(v.vy)).toBeLessThan(1e-6);
  });

  test('力度随 throwPower 缩放', () => {
    const a = shakeVelocity(10, 0, 1);
    const b = shakeVelocity(10, 0, 2);
    expect(b.vx).toBeGreaterThan(a.vx);
  });
});
