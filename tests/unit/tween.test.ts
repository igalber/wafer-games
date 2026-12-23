import { expect, test } from '@playwright/test';
import { cancelTweens, tween, updateTweens, wait } from '../../src/tween';

test('a tween ends exactly at 1 and then resolves', async () => {
  const seen: number[] = [];
  let done = false;
  void tween(1, (k) => seen.push(k)).then(() => { done = true; });
  updateTweens(0.5);
  await Promise.resolve();
  expect(done).toBe(false);
  updateTweens(5);
  await Promise.resolve();
  expect(seen).toEqual([0.5, 1]);
  expect(done).toBe(true);
});

test('cancelling abandons the sequences that wait', async () => {
  let resumed = false;
  void wait(1).then(() => { resumed = true; });
  cancelTweens();
  updateTweens(2);
  await Promise.resolve();
  expect(resumed).toBe(false);
});
