import { test as plain } from '@playwright/test';
import { expect, test } from './game';

const CAPTIONS = ['Aligning wafer', 'Carrier mapping in progress', 'Waiting for 200 ms delay', 'Loading error database', 'Connecting to host', 'Analyzing results'];

test('the loading screen covers the menu until the game is ready', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await page.route('**/src/main.ts*', async (route) => { await held; await route.continue(); });
  await page.goto('/');
  await expect(page.locator('#loading li')).toHaveText(CAPTIONS);
  // One caption at a time, and they take turns.
  const shown = () => page.evaluate(() => [...document.querySelectorAll('#loading li')].filter((li) => Number(getComputedStyle(li).opacity) > 0.5).map((li) => li.textContent));
  const seen = new Set<string>();
  await expect.poll(async () => {
    const now = await shown();
    expect(now.length).toBeLessThanOrEqual(1);
    now.forEach((c) => seen.add(c!));
    return seen.size;
  }, { intervals: [200] }).toBe(CAPTIONS.length);
  await expect(page.locator('#hud')).toHaveAttribute('inert');
  release();
  await expect(page.locator('#loading')).toHaveCount(0);
  await page.click('#play-defense');
  await expect(page.locator('#tree')).toBeVisible();
});

// Without the watch for errors, as this one is expected.
plain('a game that cannot be loaded says so', async ({ page }) => {
  await page.route('**/src/main.ts*', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#loading p')).toContainText('could not start');
});
