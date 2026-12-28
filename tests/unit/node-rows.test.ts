import { expect, test } from '@playwright/test';
import { clean, nodeAndCount, withNode } from '../../src/save';

test('the node of a run or night is kept in one of its numbers, and the rows stay as long', () => {
  expect(withNode('run', 0, 90)).toBe(90); // As before there were nodes.
  expect(nodeAndCount('run', withNode('run', 1, 90))).toEqual({ node: 1, count: 90 });
  expect(nodeAndCount('night', withNode('night', 1, 4321))).toEqual({ node: 1, count: 4321 });
  expect(nodeAndCount('night', withNode('night', 1, 1e9))).toEqual({ node: 1, count: 99_999 });
  const runs = [[1.8e12, 1_234_567, 100, 12_345, 123_456, 190]], nights = [[1.8e12, 123_456, 199_999]];
  expect(clean({ era: 1000, runs, nights })).toMatchObject({ runs, nights });
});
