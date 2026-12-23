import { expect, test } from 'vitest';
import { moveItem } from './reorder';

test('moves an item forward and backward', () => {
  expect(moveItem(['A', 'B', 'C', 'D'], 0, 2)).toEqual(['B', 'C', 'A', 'D']);
  expect(moveItem(['A', 'B', 'C', 'D'], 3, 0)).toEqual(['D', 'A', 'B', 'C']);
  expect(moveItem(['A', 'B'], 1, 1)).toEqual(['A', 'B']);
});

test('ignores out-of-range sources and clamps targets', () => {
  expect(moveItem(['A'], 5, 0)).toEqual(['A']);
  expect(moveItem(['A', 'B'], 0, 99)).toEqual(['B', 'A']);
  expect(moveItem(['A', 'B'], -1, 0)).toEqual(['A', 'B']);
});
