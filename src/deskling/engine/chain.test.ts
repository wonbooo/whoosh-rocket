import { describe, expect, test } from 'vitest';
import { actionLabel } from './chain';

describe('actionLabel（菜单显示名）', () => {
  test('有标签时用标签', () => {
    expect(actionLabel({ 'click-1': '打个招呼' }, 'click-1')).toBe('打个招呼');
  });

  test('没标签时退回动画名', () => {
    expect(actionLabel({}, 'click-1')).toBe('click-1');
    expect(actionLabel(undefined, 'click-1')).toBe('click-1');
  });

  test('空白标签退回动画名', () => {
    expect(actionLabel({ 'click-1': '   ' }, 'click-1')).toBe('click-1');
  });
});
