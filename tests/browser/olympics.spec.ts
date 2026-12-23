import { expect, open, play, test } from './game';

test('a lot of 8 wafers ends with its result, and the next one starts', { tag: '@critical' }, async ({ page }) => {
  await open(page);
  await page.click('#play-olympics');
  await expect(page.locator('#left')).toHaveText('8');
  await play(page, 'olympics', '#lot', 300);
  await expect(page.locator('#lot')).toBeVisible();
  await expect(page.locator('#lot-text')).toContainText('Lot total');
  await expect(page.locator('#left')).toHaveText('0');
  const best = await page.evaluate(() => Number(localStorage.getItem('wafer-games.best')));
  expect(best).toBeGreaterThan(5);
  expect(best).toBeLessThan(200);

  await page.click('#next-lot');
  await expect(page.locator('#lot')).toBeHidden();
  await page.evaluate(async () => {
    for (let i = 0; i < 600; i++) {
      (window as any).olympics.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
  });
  await expect(page.locator('#left')).toHaveText('8');
});
