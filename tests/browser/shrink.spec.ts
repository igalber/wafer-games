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

test('the highlighted button keeps the unit small, and pulses within a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.click('#play-defense');
  const found = await page.evaluate(async () => {
    const at = '/src/formula.ts';
    const { write } = await import(/* @vite-ignore */ at);
    document.querySelector<HTMLElement>('#tree')!.hidden = false;
    const button = document.createElement('button');
    button.className = 'primary shrink-ready';
    document.querySelector('#go')!.prepend(write(button, 'Move to 14 nm'));
    // At the largest moment of the pulse, with the ring around it.
    const [beckon] = button.getAnimations();
    beckon.pause();
    beckon.currentTime = Number(beckon.effect!.getTiming().duration) / 2;
    const box = button.getBoundingClientRect(), style = getComputedStyle(button);
    const ring = Math.max(...[...style.boxShadow.matchAll(/0px 0px 0px ([\d.]+)px/g)].map((m) => Number(m[1]))) * Number(style.scale);
    const unit = button.querySelector('.formula')!;
    return { left: box.left - ring, right: box.right + ring, ring, font: getComputedStyle(unit).fontFamily, unit: unit.textContent };
  });
  expect(found.unit).toBe('14 nm');
  expect(found.font).toContain('Rubik');
  expect(found.ring).toBeGreaterThan(5);
  expect(found.left).toBeGreaterThanOrEqual(0);
  expect(found.right).toBeLessThanOrEqual(390);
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
