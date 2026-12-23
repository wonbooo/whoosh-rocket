import { describe, expect, test } from 'vitest';
import { normalizeLabels } from './config';

describe('normalizeLabels', () => {
  test('只保留非空字符串并 trim', () => {
    expect(
      normalizeLabels({
        'click-1': '  打个招呼  ',
        'click-2': '',
        extra: 1,
        '': '空名',
      }),
    ).toEqual({ 'click-1': '打个招呼' });
  });

  test('非对象返回空表', () => {
    expect(normalizeLabels(null)).toEqual({});
    expect(normalizeLabels('x')).toEqual({});
    expect(normalizeLabels(['x'])).toEqual({});
  });

  test('超长标签截到 40 个字符', () => {
    const label = 'a'.repeat(80);
    expect(normalizeLabels({ a: label }).a).toHaveLength(40);
  });
});
