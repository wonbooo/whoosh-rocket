import { describe, expect, test } from 'vitest';
import type { PetConfig } from '../config';
import { addAction, referencedActions, removeAction } from './action-config';

function config(): PetConfig {
  return {
    pack: 'momo',
    assetPack: 'momo',
    name: 'Momo',
    size: 460,
    outfit: 'default',
    outfits: {},
    position: { corner: 'bottom-right', marginX: 24, marginY: 24 },
    animations: {
      idle: ['idle1'],
      turn: ['turn1'],
      clicks: ['click1'],
      drag: ['drag1'],
      moves: { default: { minDist: 60, maxDist: 240 }, actions: [] },
      categories: [{ id: '其他', weight: 20, actions: ['c1'] }],
      workStatus: ['idle1', 'idle1', 'idle1', 'idle1', 'idle1', 'idle1'],
      labels: { c1: '动作一' },
    },
    animationWeights: { idle: 10, turn: 5, move: 5 },
    menu: { actions: true },
    lines: { click: [], sleep: '', wake: '', dream: [] },
    physics: {
      gravity: 1400,
      restitution: 0.5,
      groundFriction: 5,
      throwPower: 1,
      maxThrowSpeed: 3600,
      deadZoneSpeed: 500,
    },
    ai: { persona: '', memoryRounds: 10 },
    mutter: { enabled: false, minSeconds: 90, maxSeconds: 240, lines: [] },
    roam: { enabled: false, minSeconds: 90, maxSeconds: 240, speed: 110 },
    dreamTalk: { enabled: false, minSeconds: 480, maxSeconds: 1200 },
    voice: { edge: '', rate: 0 },
  };
}

describe('addAction', () => {
  test('加入待机和分类', () => {
    const a = addAction(config(), 'new1', 'idle');
    expect(a.animations.idle).toContain('new1');
    const b = addAction(a, 'new2', 'category:其他');
    expect(b.animations.categories[0]?.actions).toContain('new2');
  });

  test('加入工作状态保持六档长度', () => {
    const next = addAction(
      addAction(config(), 'work', 'work:2'),
      'idle2',
      'idle',
    );
    expect(next.animations.workStatus).toHaveLength(6);
    expect(next.animations.workStatus[2]).toBe('work');
  });
});

describe('removeAction', () => {
  test('从所有池删除并标记文件可删', () => {
    const result = removeAction(config(), 'c1');
    expect(result.removed).toBe(true);
    expect(result.deleteAsset).toBe(true);
    expect(result.config.animations.categories).toHaveLength(0);
    expect(result.config.animations.labels.c1).toBeUndefined();
  });

  test('最后一个待机动作不能删除', () => {
    expect(() => removeAction(config(), 'idle1')).toThrow();
  });

  test('工作状态引用会换成待机占位', () => {
    const base = config();
    base.animations.idle.push('idle2');
    const result = removeAction(base, 'idle1');
    expect(
      result.config.animations.workStatus.every((name) => name === 'idle2'),
    ).toBe(true);
  });

  test('同名动作会从所有池一起删除', () => {
    const base = config();
    base.animations.clicks.push('c1');
    const result = removeAction(base, 'c1');
    expect(result.removed).toBe(true);
    expect(referencedActions(result.config).has('c1')).toBe(false);
  });
});
