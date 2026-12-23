import { drawn, expect, open, test } from './game';

test('the bundle that is deployed starts every mode', { tag: '@critical' }, async ({ page }) => {
  await open(page);
  expect(await page.evaluate(() => 'game' in window)).toBe(false); // No test hooks for players.
  await page.click('#play-defense');
  await page.click('#run');
  await expect(page.locator('#wave')).toBeVisible();
  await drawn(page);
  await page.click('#pause');
  await page.click('#play-olympics');
  await expect(page.locator('#left')).toHaveText('8');
  await expect(page.locator('#left')).toBeVisible();
  await drawn(page);
  await page.click('#pause');
  await page.click('#play-practice');
  await expect(page.locator('#accuracy')).toBeVisible();
  await drawn(page);
});
