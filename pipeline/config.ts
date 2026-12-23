/**
 * 素材管线的目录与参数：源视频、中间产物、最终播放资源的位置。
 * 只放常量与路径函数，不碰文件系统。
 * @module config
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** apps/deskling 根目录（本文件在 pipeline/ 下）。 */
export const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** 管线工作区：源视频与中间产物都放这里，整目录不入库。 */
export const WORK_ROOT = process.env.DESKLING_PIPELINE_WORK
  ? resolve(process.env.DESKLING_PIPELINE_WORK)
  : join(APP_ROOT, 'pipeline', 'work');

/** 宠物包 id 规则，与 src/config.ts 的 PACK_PATTERN 一致。 */
export const PACK_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

/** 归一化画布（16:9，宽高均为偶数）：容纳最宽动作，站立高度统一。 */
export const CANVAS_W = 2176;
export const CANVAS_H = 1224;
/** 归一化后的站立高度（px）。 */
export const TARGET_HEIGHT = 900;
/** 脚底距画布底部的留白（px）。 */
export const FEET_MARGIN = 100;

/** 播放变体尺寸：与舞台 16:9 一致。 */
export const PLAY_W = 640;
export const PLAY_H = 360;

/** 绿幕抠像参数（HSV 色相判定，见 chroma.ts）。 */
export const CHROMA = {
  hueMin: 70,
  hueMax: 170,
  satMin: 0.15,
  valMin: 0.15,
  feather: 6,
} as const;

/** 各步骤的 VP9 质量参数（0–63，越小越清晰）。 */
export const CRF = {
  chroma: 30,
  normalize: 30,
  pr: 32,
  play: 40,
} as const;

/** 一个宠物包的工作目录。 */
export interface StepDirs {
  /** 绿幕源视频（*.mp4）。 */
  source: string;
  /** 手工抠像的透明 mov。 */
  pr: string;
  /** 抠像后的透明 webm。 */
  step02: string;
  /** 归一化母版。 */
  step03: string;
  /** 640×360 播放变体。 */
  step04: string;
}

/** 某个包的工作目录集合。 */
export function stepDirs(pack: string): StepDirs {
  const root = join(WORK_ROOT, pack);
  return {
    source: join(root, 'source'),
    pr: join(root, 'pr'),
    step02: join(root, 'step02'),
    step03: join(root, 'step03'),
    step04: join(root, 'step04'),
  };
}

/** 某个包的最终播放资源目录。 */
export function packAnimDir(pack: string): string {
  return join(APP_ROOT, 'public', 'pets', pack, 'anim');
}
