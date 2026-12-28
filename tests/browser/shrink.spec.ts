import type { Page } from '@playwright/test';
import { expect, open, test } from './game';

/* The move to the next node (`src/shrink.ts`). Nothing in the game starts it yet, so the dev build offers `window.shrink`. */

/** Starts it, and notes when it has resolved. */
const start = (page: Page) => page.evaluate(() => {
  const w = window as any;
  w.shrunk = false;
  w.shrink.play(0, 1).then(() => { w.shrunk = true; });
});
const over = (page: Page) => page.waitForFunction(() => (window as any).shrunk);
const canvases = (page: Page) => page.locator('canvas').count();

test('the move to the next node ends by itself and leaves nothing behind', async ({ page }) => {
  await open(page);
  const before = await canvases(page);
  await start(page);
  await expect(page.locator('#shrink canvas')).toBeVisible();
  await over(page);
  await expect(page.locator('#shrink')).toHaveCount(0);
  expect(await canvases(page)).toBe(before);
});

test('a tap or Escape skips the move, without opening the menu', async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  await expect(page.locator('#menu')).toBeHidden();

  await start(page);
  await page.waitForTimeout(600); // A click right away counts as the second of a double click.
  await page.locator('#shrink').click();
  await expect(page.locator('#shrink')).toHaveCount(0, { timeout: 1000 });
  await over(page);

  await start(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('#shrink')).toHaveCount(0, { timeout: 1000 });
  await over(page);
  await expect(page.locator('#menu')).toBeHidden();

  // And Escape is the game's again.
  await page.keyboard.press('Escape');
  await expect(page.locator('#menu')).toBeVisible();
});

test('with reduced motion the move is a short fade', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const seconds = await page.evaluate(async () => {
    const started = performance.now();
    await (window as any).shrink.play(0, 1);
    return (performance.now() - started) / 1000;
  });
  expect(seconds).toBeGreaterThan(1);
  expect(seconds).toBeLessThan(4); // Against 6 with motion.
  await expect(page.locator('#shrink')).toHaveCount(0);
});
