import { expect, open, test } from './game';

const progress = (page: import('@playwright/test').Page) => page.evaluate(() => {
  const { progress } = (window as any).game;
  return { ram: progress.ram as number, count: progress.count as number };
});

test('a node without the one before it is dropped, and so are unknown ones', async ({ page }) => {
  await open(page, { ram: 10, owned: ['servo1', 'port1', 'curtain1', 'nonsense9'] }); // curtain1 needs toss1.
  expect(await progress(page)).toEqual({ ram: 10, count: 2 });
});

test('damaged storage starts afresh', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('wafer-games.progress', '{oops'));
  await open(page);
  expect(await progress(page)).toEqual({ ram: 0, count: 0 });
});
