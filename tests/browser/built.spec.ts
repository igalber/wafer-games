import { expect, open, test } from './game';

test('the bundle that is deployed starts every mode', async ({ page }) => {
  await open(page);
  expect(await page.evaluate(() => 'game' in window)).toBe(false); // No test hooks for players.
  await page.click('#play-defense');
  await page.click('#run');
  await expect(page.locator('#hint')).toHaveText('Tap the FOUP to load it');
  await page.click('#pause');
  await page.click('#play-olympics');
  await expect(page.locator('#hint')).toHaveText('Tap the FOUP to load it');
  await page.click('#pause');
  await page.click('#play-practice');
  await expect(page.locator('#hint')).toHaveText('Tap the FOUP to load it');
});
