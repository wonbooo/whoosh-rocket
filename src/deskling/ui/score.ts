/**
 * 得分信息卡与粒子：停留时长与粒子的随机生成。
 * 只算数字，不碰 React 与 DOM；渲染在 ScorePopup。
 * @module score
 */

/** 信息卡停留时长（ms）：比气泡短，够读即可。 */
export const SCORE_POPUP_MS = 2200;

/** 单次爆发的粒子数。 */
const BURST_COUNT = 20;
/** 粒子初速范围（px/s）。 */
const BURST_SPEED_MIN = 120;
const BURST_SPEED_MAX = 460;
/** 重力（px/s²）：粒子向上喷出后回落。 */
const BURST_GRAVITY = 700;
/** 粒子寿命范围（ms）。 */
const BURST_LIFE_MIN = 500;
const BURST_LIFE_MAX = 900;
/** 粒子半径范围（px）。 */
const BURST_RADIUS_MIN = 3;
const BURST_RADIUS_MAX = 7;

/** 暖色盘（积分与庆祝感）。 */
const BURST_COLORS = [
  '#ffb300',
  '#ff8f00',
  '#ff7043',
  '#f4511e',
  '#ffc400',
  '#ffd54f',
  '#ef5350',
] as const;

/** 一颗粒子：整套轨迹在生成时算好，CSS 关键帧只负责插值。 */
export interface ScoreParticle {
  /** 相对点击点的最终位移（px）。 */
  dx: number;
  dy: number;
  /** 半程位移，让关键帧画出抛物线。 */
  midX: number;
  midY: number;
  /** 寿命（ms），同时是动画时长。 */
  life: number;
  /** 直径（px）。 */
  diameter: number;
  color: string;
}

/**
 * 生成一次粒子爆发：随机方向初速 + 重力回落，参数与 dsh-pet 同一套。
 *
 * @returns 每颗粒子的位移、寿命、大小与颜色。
 */
export function makeScoreParticles(): ScoreParticle[] {
  const particles: ScoreParticle[] = [];
  for (let index = 0; index < BURST_COUNT; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed =
      BURST_SPEED_MIN + Math.random() * (BURST_SPEED_MAX - BURST_SPEED_MIN);
    const life =
      BURST_LIFE_MIN + Math.random() * (BURST_LIFE_MAX - BURST_LIFE_MIN);
    const seconds = life / 1000;
    const half = seconds / 2;
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed - 80;
    particles.push({
      dx: vx * seconds,
      dy: vy * seconds + 0.5 * BURST_GRAVITY * seconds * seconds,
      midX: vx * half,
      midY: vy * half + 0.5 * BURST_GRAVITY * half * half,
      life,
      diameter:
        (BURST_RADIUS_MIN +
          Math.random() * (BURST_RADIUS_MAX - BURST_RADIUS_MIN)) *
        2,
      color:
        BURST_COLORS[Math.floor(Math.random() * BURST_COLORS.length)] ??
        BURST_COLORS[0],
    });
  }
  return particles;
}
