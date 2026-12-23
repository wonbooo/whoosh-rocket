import type { PetConfig } from '../config';
import type { AppSettings } from './types';

/**
 * 把应用设置叠加到宠物包配置上。
 * size / position / physics / animation pools / persona 都是可选项：没设置就跟随宠物包。
 */
export function applySettings(
  config: PetConfig,
  settings: AppSettings,
): PetConfig {
  const pet = settings.pet;
  const overrides = pet.animations;
  const sleep = config.animations.sleep;
  const sleepStart = overrides?.sleepStart?.trim() || sleep?.start;
  const sleepLoop = overrides?.sleepLoop?.trim() || sleep?.loop;
  const sleepEnd = overrides?.sleepEnd?.trim() || sleep?.end;
  const nextSleep =
    sleepStart && sleepLoop && sleepEnd
      ? {
          start: sleepStart,
          loop: sleepLoop,
          end: sleepEnd,
          ...(sleep?.poses ? { poses: sleep.poses } : {}),
        }
      : sleep;

  return {
    ...config,
    size: pet.size ?? config.size,
    position: pet.position
      ? {
          corner: pet.position.corner,
          marginX: pet.position.marginX,
          marginY: pet.position.marginY,
        }
      : config.position,
    physics: pet.physics ? { ...pet.physics } : config.physics,
    animations: {
      idle:
        overrides?.idle && overrides.idle.length > 0
          ? overrides.idle
          : config.animations.idle,
      turn: config.animations.turn,
      clicks:
        overrides?.clicks && overrides.clicks.length > 0
          ? overrides.clicks
          : config.animations.clicks,
      drag:
        overrides?.drag && overrides.drag.length > 0
          ? overrides.drag
          : config.animations.drag,
      moves: config.animations.moves,
      categories: config.animations.categories,
      workStatus: config.animations.workStatus,
      labels: config.animations.labels,
      ...(nextSleep ? { sleep: nextSleep } : {}),
    },
    ai: {
      persona: settings.behavior.persona.trim() || config.ai.persona,
      memoryRounds: settings.behavior.memoryRounds,
    },
    mutter: {
      ...config.mutter,
      enabled: settings.behavior.mutterEnabled && config.mutter.enabled,
      minSeconds: settings.behavior.mutterMinSeconds,
      maxSeconds: settings.behavior.mutterMaxSeconds,
    },
    roam: pet.roam,
    dreamTalk: pet.dreamTalk,
    outfit: pet.outfit || config.outfit,
  };
}
