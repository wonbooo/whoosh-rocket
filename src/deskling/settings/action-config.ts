/**
 * 宠物动作编辑：在配置对象上增加/删除一个动画名。
 * 纯函数，不读写文件；删除时保留工作状态六档索引，必要时用待机动作占位。
 * @module settings/action-config
 */

import type { PetConfig } from '../config';

export type ActionTarget =
  | 'idle'
  | 'turn'
  | 'click'
  | 'drag'
  | 'move'
  | 'sleep'
  | `category:${string}`
  | `work:${number}`;

export interface RemoveActionResult {
  config: PetConfig;
  /** 配置里还有没有这个名字。 */
  removed: boolean;
  /** 删除后已无任何池引用，可以连带删文件。 */
  deleteAsset: boolean;
}

function cloneConfig(config: PetConfig): PetConfig {
  return JSON.parse(JSON.stringify(config)) as PetConfig;
}

/** 收集配置里所有被引用的动画名（含工作状态占位）。 */
export function referencedActions(config: PetConfig): Set<string> {
  const names = new Set<string>();
  const animations = config.animations;
  for (const name of [
    ...animations.idle,
    ...animations.turn,
    ...animations.clicks,
    ...animations.drag,
  ]) {
    names.add(name);
  }
  for (const action of animations.moves.actions) names.add(action.name);
  for (const category of animations.categories) {
    for (const name of category.actions) names.add(name);
  }
  for (const name of animations.workStatus) if (name) names.add(name);
  if (animations.sleep) {
    names.add(animations.sleep.start);
    names.add(animations.sleep.loop);
    names.add(animations.sleep.end);
    for (const pose of animations.sleep.poses ?? []) {
      names.add(pose.start);
      names.add(pose.loop);
      names.add(pose.end);
    }
  }
  return names;
}

/** 把一个动画加入指定动作池；重复目标不会重复插入。 */
export function addAction(
  config: PetConfig,
  name: string,
  target: ActionTarget,
): PetConfig {
  const next = cloneConfig(config);
  const animations = next.animations;
  if (target === 'idle') {
    if (!animations.idle.includes(name)) animations.idle.push(name);
  } else if (target === 'turn') {
    if (!animations.turn.includes(name)) animations.turn.push(name);
  } else if (target === 'click') {
    if (!animations.clicks.includes(name)) animations.clicks.push(name);
  } else if (target === 'drag') {
    if (!animations.drag.includes(name)) animations.drag.push(name);
  } else if (target === 'move') {
    if (!animations.moves.actions.some((action) => action.name === name)) {
      animations.moves.actions.push({ name });
    }
  } else if (target === 'sleep') {
    // 便捷入口：同一段动画同时作为入睡/循环/醒来。
    animations.sleep = { start: name, loop: name, end: name };
  } else if (target.startsWith('work:')) {
    const index = Number(target.slice(5));
    if (!Number.isInteger(index) || index < 0 || index > 5) return next;
    const fallback = animations.idle[0] ?? name;
    while (animations.workStatus.length < 6)
      animations.workStatus.push(fallback);
    animations.workStatus[index] = name;
  } else if (target.startsWith('category:')) {
    const id = target.slice(9) || '自定义';
    const category = animations.categories.find((item) => item.id === id);
    if (category) {
      if (!category.actions.includes(name)) category.actions.push(name);
    } else {
      animations.categories.push({ id, weight: 20, actions: [name] });
    }
  }
  return next;
}

/**
 * 从所有动作池中删除一个名字。
 * 最后一个待机动作不允许删除；睡觉三件套缺一会移除整个 sleep 配置。
 */
export function removeAction(
  config: PetConfig,
  name: string,
): RemoveActionResult {
  const next = cloneConfig(config);
  const animations = next.animations;
  if (animations.idle.includes(name) && animations.idle.length === 1) {
    throw new Error('至少要保留一个待机动作');
  }
  animations.idle = animations.idle.filter((item) => item !== name);
  animations.turn = animations.turn.filter((item) => item !== name);
  animations.clicks = animations.clicks.filter((item) => item !== name);
  animations.drag = animations.drag.filter((item) => item !== name);
  animations.moves.actions = animations.moves.actions.filter(
    (action) => action.name !== name,
  );
  for (const category of animations.categories) {
    category.actions = category.actions.filter((item) => item !== name);
  }
  animations.categories = animations.categories.filter(
    (category) => category.actions.length > 0,
  );
  const fallback = animations.idle[0] ?? animations.clicks[0] ?? name;
  if (animations.workStatus.length > 0) {
    animations.workStatus = animations.workStatus.map((item) =>
      item === name ? fallback : item,
    );
  }
  if (animations.sleep) {
    const sleep = animations.sleep;
    const broken =
      sleep.start === name || sleep.loop === name || sleep.end === name;
    const posesBroken = (sleep.poses ?? []).some(
      (pose) => pose.start === name || pose.loop === name || pose.end === name,
    );
    if (broken || posesBroken) delete animations.sleep;
  }
  delete next.animations.labels[name];
  const referenced = referencedActions(next);
  return {
    config: next,
    removed: !referenced.has(name),
    deleteAsset: !referenced.has(name),
  };
}
