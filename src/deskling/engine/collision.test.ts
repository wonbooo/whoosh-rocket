import { describe, expect, test } from 'vitest';
import { collidePets, type MotionBody } from './collision';

const body = (patch: Partial<MotionBody>): MotionBody => ({
  id: 'pet',
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  vx: 0,
  vy: 0,
  ...patch,
});

describe('collidePets', () => {
  test('不重叠返回 null', () => {
    expect(
      collidePets(body({}), body({ id: 'pet-2', x: 200 }), 0.8),
    ).toBeNull();
  });

  test('水平重叠且相向运动：自己向右弹开', () => {
    const result = collidePets(
      body({ x: 40, vx: -300 }),
      body({ id: 'pet-2', x: 0, vx: 0 }),
      0.8,
    );
    expect(result).not.toBeNull();
    expect(result?.dvx).toBeGreaterThan(0);
    expect(result?.pushX).toBeGreaterThan(0);
    expect(result?.impactSpeed).toBeGreaterThan(0);
  });

  test('分开运动时不额外加速，但仍推开', () => {
    const result = collidePets(
      body({ x: 40, vx: 300 }),
      body({ id: 'pet-2', x: 0, vx: 0 }),
      0.8,
    );
    expect(result?.dvx).toBeCloseTo(0, 6);
    expect(result?.pushX).toBeGreaterThan(0);
  });

  test('垂直重叠沿纵向推开', () => {
    const result = collidePets(
      body({ x: 0, y: 40, vy: -300 }),
      body({ id: 'pet-2', x: 0, y: 0 }),
      0.8,
    );
    expect(result?.dvy).toBeGreaterThan(0);
    expect(result?.dvx).toBeCloseTo(0, 6);
  });

  test('同一只宠物不和自己撞', () => {
    expect(collidePets(body({}), body({}), 0.8)).toBeNull();
  });
});
