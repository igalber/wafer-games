import { expect, test } from '@playwright/test';
import { clean, merge, nodeAndCount, withNode } from '../../src/save';
import * as released from './released';

test('the node of a run or night is kept in one of its numbers, and the rows stay as long', () => {
  expect(withNode('run', 0, 90)).toBe(90); // As before there were nodes.
  expect(nodeAndCount('run', withNode('run', 1, 90))).toEqual({ node: 1, count: 90 });
  expect(nodeAndCount('night', withNode('night', 1, 4321))).toEqual({ node: 1, count: 4321 });
  expect(nodeAndCount('night', withNode('night', 1, 1e9))).toEqual({ node: 1, count: 99_999 });
  const runs = [[1.8e12, 1_234_567, 100, 12_345, 123_456, 190]], nights = [[1.8e12, 123_456, 199_999]];
  expect(clean({ era: 1000, runs, nights })).toMatchObject({ runs, nights });
});

test('a device with the released version passes the node of a run along', () => {
  const save = (at: number, node: number) => clean({ era: 1000, since: 1000, runs: [[at, 900, 12, 40, 30, withNode('run', node, 90)]] });
  const both = released.merge(released.clean(save(1, 1)), released.clean(save(2, 0)));
  expect(clean(both).runs.map((r) => nodeAndCount('run', r[5]))).toEqual([{ node: 1, count: 90 }, { node: 0, count: 90 }]);
  expect(merge(clean(both), save(1, 1)).runs).toEqual(both.runs);
});
