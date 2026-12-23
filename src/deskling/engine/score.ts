/**
 * 接住飞行中的宠物：按按下瞬间的速度与体型算分。
 * 不负责达标判定与展示——阈值由引擎判，信息卡与粒子在 ui/ScorePopup。
 * @module score
 */

/** 计分基准体型（px）：与走动距离共用 462px 的参考宽。 */
const SCORE_REF_WIDTH = 462;

/** 基准体型下每 100 px/s 记 1 分。 */
const SCORE_SPEED_PER_POINT = 100;

/** 达标速度阈值（px/s）：飞行中被按下时低于它不计分，维持普通点击。 */
export const SCORE_MIN_SPEED = 400;

/**
 * 接住飞行中宠物时的得分：越快、体型越小分越高。
 *
 * @param speed - 按下瞬间的飞行速度（px/s）。
 * @param size - 宠物宽度（px）。
 * @returns 得分；速度或体型非正时返回 0。
 */
export function clickScore(speed: number, size: number): number {
  if (speed <= 0 || size <= 0) return 0;
  return Math.max(
    1,
    Math.round((speed / SCORE_SPEED_PER_POINT) * (SCORE_REF_WIDTH / size)),
  );
}
