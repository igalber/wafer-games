import type { Page } from '@playwright/test';
import { atSite, expect, open, play, test } from './game';

const counters = (page: Page) => page.locator('#tally b').allTextContents();

test('the menu shows the totals of all players, and adds what is played', async ({ page }) => {
  await atSite(page, { shattered: 45_677, bonked: 1_233 });
  await open(page);
  await expect(page.locator('#tally')).toBeVisible();
  expect(await counters(page)).toEqual(['45,677', '1,233']);
  await page.click('#play-olympics');
  await play(page, 'olympics', '#lot', 600);
  await page.click('#pause');
  expect(await counters(page)).toEqual(['45,685', '1,233']);
  await page.click('#play-defense');
  await play(page, 'game', '#over', 900);
  const { kills } = await page.evaluate(() => (window as any).game.state);
  expect(kills).toBeGreaterThan(0);
  await page.click('#pause');
  expect((await counters(page))[1]).toBe((1_233 + kills).toLocaleString('en'));
  // Dummy wafers do not break.
  const before = await counters(page);
  await page.click('#play-practice');
  await page.evaluate(async () => {
    const g = (window as any).practice;
    for (let i = 0; i < 3000 && !g.state.thrown; i++) {
      if (i % 6 === 0) g.autoStep();
      g.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
  });
  await page.click('#pause');
  expect(await counters(page)).toEqual(before);
});

test('for a player with the statistics off the counters add what is played until the page is closed', async ({ page }) => {
  await atSite(page, { shattered: 100, bonked: 50 });
  await page.addInitScript(() => { localStorage['wafer-games.no-stats'] = 'yes'; });
  await open(page);
  await expect(page.locator('#tally')).toBeVisible();
  await page.click('#play-olympics');
  await play(page, 'olympics', '#lot', 600);
  await page.click('#pause');
  expect(await counters(page)).toEqual(['108', '50']);
  await page.reload();
  await expect(page.locator('#tally')).toBeVisible();
  expect(await counters(page)).toEqual(['100', '50']);
});

test('millions are shortened', async ({ page }) => {
  await atSite(page, { shattered: 12_345_678, bonked: 999_999 });
  await open(page);
  await expect(page.locator('#tally')).toBeVisible();
  expect(await counters(page)).toEqual(['12.3M', '999,999']);
});

test('without good numbers the counters stay hidden', async ({ page }) => {
  await atSite(page, { shattered: 'many', bonked: 3 });
  const answered = page.waitForResponse('**/api/totals');
  await open(page);
  await answered;
  await expect(page.locator('#tally')).toBeHidden();
  await page.click('#play-practice');
  await page.click('#pause');
  await expect(page.locator('#tally')).toBeHidden();
});
