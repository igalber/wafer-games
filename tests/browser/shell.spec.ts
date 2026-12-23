import { expect, open, state, test } from './game';

test('pausing stops the game, and resuming goes on with it', async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  await page.click('#run');
  await page.evaluate(() => (window as any).game.startWave());
  await expect.poll(async () => (await state(page)).walking).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#menu')).toBeVisible();
  const where = () => page.evaluate(() => (window as any).game.zombies.walking[0].position.z as number);
  const paused = await where();
  await page.waitForTimeout(1000);
  expect(await where()).toBe(paused);
  await page.click('#resume');
  await expect(page.locator('#menu')).toBeHidden();
  await expect.poll(where).toBeGreaterThan(paused);
});

test('switching modes swaps the HUD and leaves nothing running', { tag: '@critical' }, async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  await page.click('#run');
  await page.evaluate(() => (window as any).game.startWave());
  await page.click('#pause');
  await page.click('#play-olympics');
  await expect(page.locator('#left')).toBeVisible();
  await expect(page.locator('#wave')).toBeHidden();
  expect(await state(page)).toMatchObject({ phase: 'tree', walking: 0 });
});
