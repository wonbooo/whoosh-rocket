/**
 * 双击弹弓：第二次按下后拖拽，按拉距反向弹射。
 * 不写 DOM、不读时钟；输入是拉向量与宠物尺寸，便于单测。
 * @module slingshot
 */

/** 双击判定窗口（ms）：第二次按下距第一次不超过它即进入弹弓。 */
export const SLINGSHOT_DOUBLE_MS = 200;

/** 「一倍力度」的参考拉距 = 宠物宽 × 该比例。 */
const REF_RATIO = 0.6;

/** 一倍力度的初速锚点（px/s）。 */
const SPEED_ANCHOR = 1200;

/** 拉距（px）→ 力度倍率；线性、单调、不夹取。 */
export function slingshotPower(dist: number, size: number): number {
  const ref = size > 0 ? size * REF_RATIO : 0;
  if (!(ref > 0) || !(dist > 0) || !Number.isFinite(dist)) return 0;
  return dist / ref;
}

/**
 * 拉向量（从按下时的宠物中心指向松手时的中心，屏幕坐标 y 向下）→ 初速。
 * 弹射方向与拉向相反。
 *
 * @param pullX - 横向拉距（px）。
 * @param pullY - 纵向拉距（px）。
 * @param size - 宠物宽度（px）。
 * @returns 初速、力度与拉距；无拉距时全为 0。
 */
export function slingshotVelocity(
  pullX: number,
  pullY: number,
  size: number,
): { vx: number; vy: number; power: number; dist: number } {
  const dist = Math.hypot(pullX, pullY);
  const power = slingshotPower(dist, size);
  if (power <= 0) return { vx: 0, vy: 0, power: 0, dist };
  // 角度约定与 dsh-pet 一致：0 度 = 正右、逆时针为正；屏幕 y 向下，所以 vy 取负。
  const angle = Math.atan2(pullY, -pullX);
  const speed = SPEED_ANCHOR * power;
  return {
    vx: Math.cos(angle) * speed,
    vy: -Math.sin(angle) * speed,
    power,
    dist,
  };
}
