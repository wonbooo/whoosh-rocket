import type { PhysicsConfig } from '../config';

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface ThrowState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface ThrowStep {
  impactSpeed: number;
  atRest: boolean;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/** 空气阻力（1/s）：只压横向速度，避免甩出后在地上滑太久。 */
const AIR_DRAG = 0.6;

/** 每次反弹额外损耗：硬甩出去不该弹十几秒。 */
const BOUNCE_LOSS = 0.82;

/** 落地垂直速度低于它就贴地，不再弹。 */
const GROUND_STOP = 250;

/**
 * 抛掷积分：重力 + 四边反弹 + 地面摩擦 + 8px 子步防穿透。
 * 返回本帧最大落地冲击速度（给 Q 弹用）和是否已经静止。
 *
 * @param gravity - 可选重力向量（手机倾斜）；缺省用 physics.gravity 竖直向下。
 */
export function integrateThrow(
  s: ThrowState,
  p: PhysicsConfig,
  b: Bounds,
  dt: number,
  gravity?: { x: number; y: number },
): ThrowStep {
  const speed = Math.hypot(s.vx, s.vy);
  const steps = Math.max(1, Math.min(64, Math.ceil((speed * dt) / 8)));
  const h = dt / steps;
  let impactSpeed = 0;
  const gx = gravity?.x ?? 0;
  const gy = gravity?.y ?? p.gravity;

  for (let i = 0; i < steps; i += 1) {
    s.vx *= Math.exp(-AIR_DRAG * h);
    s.vx += gx * h;
    s.vy += gy * h;
    s.x += s.vx * h;
    s.y += s.vy * h;

    if (s.x < b.minX) {
      s.x = b.minX;
      if (s.vx < 0) s.vx = -s.vx * p.restitution;
    } else if (s.x > b.maxX) {
      s.x = b.maxX;
      if (s.vx > 0) s.vx = -s.vx * p.restitution;
    }

    if (s.y < b.minY) {
      s.y = b.minY;
      if (s.vy < 0) s.vy = -s.vy * p.restitution * BOUNCE_LOSS;
    } else if (s.y > b.maxY) {
      s.y = b.maxY;
      if (s.vy > 0) {
        impactSpeed = Math.max(impactSpeed, s.vy);
        s.vy = -s.vy * p.restitution * BOUNCE_LOSS;
        s.vx *= Math.exp(-p.groundFriction * h);
        if (Math.abs(s.vy) < GROUND_STOP) s.vy = 0;
      }
    }
  }

  const atRest =
    s.y >= b.maxY - 1 && Math.abs(s.vy) < 40 && Math.abs(s.vx) < 20;
  if (atRest) {
    s.y = b.maxY;
    s.vx = 0;
    s.vy = 0;
  }
  return { impactSpeed, atRest };
}

/** 过阻尼弹簧：ζ = c / (2√k) ≈ 1.06，跟手但不 overshoot。 */
export class Spring {
  x: number;
  y: number;
  vx = 0;
  vy = 0;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }

  step(tx: number, ty: number, dt: number, k = 200, c = 30): void {
    const ax = (tx - this.x) * k - this.vx * c;
    const ay = (ty - this.y) * k - this.vy * c;
    this.vx += ax * dt;
    this.vy += ay * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }
}
