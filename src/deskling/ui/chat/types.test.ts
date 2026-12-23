import { describe, expect, test } from 'vitest';
import { parseMemories, stripTags } from './types';

describe('long-term memory tags', () => {
  test('抽出 [记住: …] 标记', () => {
    expect(
      parseMemories('好呀 [记住: 主人喜欢猫] 我记住了 [记住：生日是五月]'),
    ).toEqual(['主人喜欢猫', '生日是五月']);
  });

  test('展示时去掉记忆标记', () => {
    expect(stripTags('好呀 [记住: 主人喜欢猫]')).toBe('好呀');
  });

  test('没有标记时返回空数组', () => {
    expect(parseMemories('普通回复')).toEqual([]);
  });
});
