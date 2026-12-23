import { describe, expect, test } from 'vitest';
import { buildImportConfig, guessRole, type ImportClip } from './import-config';

const clip = (
  name: string,
  role: ImportClip['role'] = 'category',
): ImportClip => ({
  file: `${name}.mp4`,
  name,
  extension: 'mp4',
  role,
});

describe('guessRole', () => {
  test('中文文件名', () => {
    expect(guessRole('待机呼吸.mp4')).toBe('idle');
    expect(guessRole('点击回应-开心.mp4')).toBe('click');
    expect(guessRole('睡觉-循环.mp4')).toBe('sleep_loop');
    expect(guessRole('工作状态-思考冒泡.mp4')).toBe('work_thinking');
    expect(guessRole('螃蟹走路.mp4')).toBe('move');
  });

  test('英文文件名', () => {
    expect(guessRole('idle_01.mp4')).toBe('idle');
    expect(guessRole('click-happy.mp4')).toBe('click');
    expect(guessRole('drag.mp4')).toBe('drag');
    expect(guessRole('sleep-end.mp4')).toBe('sleep_end');
    expect(guessRole('walk.mp4')).toBe('move');
  });

  test('猜不到归到分类', () => {
    expect(guessRole('mystery.mp4')).toBe('category');
  });
});

describe('buildImportConfig', () => {
  test('生成动画池与工作状态索引', () => {
    const text = buildImportConfig({
      id: 'momo',
      name: 'Momo',
      clips: [
        clip('待机', 'idle'),
        clip('点击', 'click'),
        clip('拖拽', 'drag'),
        clip('走路', 'move'),
        clip('睡觉开始', 'sleep_start'),
        clip('睡觉循环', 'sleep_loop'),
        clip('睡觉起来', 'sleep_end'),
        clip('思考', 'work_thinking'),
        clip('出错', 'work_error'),
      ],
    });
    const config = JSON.parse(text) as {
      assetPack: string;
      animations: { idle: string[]; sleep?: unknown; workStatus: string[] };
      animationWeights: { move: number };
    };
    expect(config.assetPack).toBe('momo');
    expect(config.animations.idle).toEqual(['待机']);
    expect(config.animations.sleep).toBeTruthy();
    expect(config.animations.workStatus[0]).toBe('思考');
    expect(config.animations.workStatus[5]).toBe('出错');
    expect(config.animationWeights.move).toBe(5);
  });

  test('没有待机时用第一个动画兜底', () => {
    const config = JSON.parse(
      buildImportConfig({
        id: 'momo',
        name: 'Momo',
        clips: [clip('点击', 'click')],
      }),
    ) as { animations: { idle: string[] } };
    expect(config.animations.idle).toEqual(['点击']);
  });

  test('全部忽略时报错', () => {
    expect(() =>
      buildImportConfig({
        id: 'momo',
        name: 'Momo',
        clips: [clip('点击', 'ignore')],
      }),
    ).toThrow();
  });
});
