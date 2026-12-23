/**
 * 跨窗口宠物互撞：AABB 重叠 + 沿最小穿透轴施加冲量。
 * 纯计算，不读写 DOM/窗口；每个窗口只算“自己这一侧”的速度变化与推开位移。
 * @module collision
 */

/** 一只宠物的运动体（屏幕 CSS px / px·s⁻¹）。 */
export interface MotionBody {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
}

/** 结算结果：应用到自己的速度增量与推开位移。 */
export interface CollisionResolution {
  /** 速度增量（px/s）。 */
  dvx: number;
  dvy: number;
  /** 推开位移（px），让两只宠物同帧开始分离。 */
  pushX: number;
  pushY: number;
  /** 沿法线的相对接近速度绝对值。 */
  impactSpeed: number;
}

/**
 * 结算自己与另一只宠物的碰撞。
 *
 * @param self - 自己的运动体。
 * @param other - 另一只宠物的运动体。
 * @param restitution - 弹性（0..1）。
 * @returns 无重叠返回 null；否则给出自己的速度增量与推开量。
 */
export function collidePets(
  self: MotionBody,
  other: MotionBody,
  restitution: number,
): CollisionResolution | null {
  if (self.id === other.id || self.w <= 0 || self.h <= 0) return null;
  const overlapX =
    Math.min(self.x + self.w, other.x + other.w) - Math.max(self.x, other.x);
  const overlapY =
    Math.min(self.y + self.h, other.y + other.h) - Math.max(self.y, other.y);
  if (overlapX <= 0 || overlapY <= 0) return null;

  const selfCx = self.x + self.w / 2;
  const selfCy = self.y + self.h / 2;
  const otherCx = other.x + other.w / 2;
  const otherCy = other.y + other.h / 2;
  let nx = 0;
  let ny = 0;
  let overlap: number;
  if (overlapX < overlapY) {
    nx = selfCx >= otherCx ? 1 : -1;
    overlap = overlapX;
  } else {
    ny = selfCy >= otherCy ? 1 : -1;
    overlap = overlapY;
  }

  const relative = (self.vx - other.vx) * nx + (self.vy - other.vy) * ny;
  const m1 = Math.max(1, self.w * self.w);
  const m2 = Math.max(1, other.w * other.w);
  const impulse =
    relative < 0
      ? Math.max(0, (-(1 + restitution) * relative) / (1 / m1 + 1 / m2))
      : 0;
  const push = overlap / 2 + 0.5;
  return {
    dvx: (impulse / m1) * nx,
    dvy: (impulse / m1) * ny,
    pushX: nx * push,
    pushY: ny * push,
    impactSpeed: Math.abs(relative),
  };
}
