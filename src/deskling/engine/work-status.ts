/**
 * 工作状态：与宠物包 animations.workStatus 的索引一一对应。
 * 只定义类型与顺序，不依赖 React/引擎。
 * @module work-status
 */

/** 工作状态档位。 */
export type WorkStatus =
  'thinking' | 'working' | 'result' | 'waiting' | 'success' | 'error';

/** 宠物包 workStatus 数组的顺序。 */
export const WORK_STATUS_ORDER: readonly WorkStatus[] = [
  'thinking',
  'working',
  'result',
  'waiting',
  'success',
  'error',
];

/** 状态在 workStatus 数组里的索引；未知状态返回 -1。 */
export function workStatusIndex(status: WorkStatus): number {
  return WORK_STATUS_ORDER.indexOf(status);
}
