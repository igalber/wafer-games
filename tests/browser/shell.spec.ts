import { WEB, type WebNode } from '../../src/balance';
import { expect, open, pass, state, test } from './game';

test('pausing stops the game, and resuming goes on with it', async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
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
  await page.evaluate(() => (window as any).game.startWave());
  await page.click('#pause');
  await page.click('#play-olympics');
  await expect(page.locator('#left')).toBeVisible();
  await expect(page.locator('#wave')).toBeHidden();
  expect(await state(page)).toMatchObject({ phase: 'tree', walking: 0 });
});

test('Escape pauses and goes on in every mode, and no other key does anything', async ({ page }) => {
  const all = (n: WebNode): string[] => [n.id, ...n.next.flatMap(all)];
  const press = async () => { for (const key of ['Space', 'Enter', '1', '2', '3', '4', '5']) await page.keyboard.press(key); };
  const menu = page.locator('#menu');
  /** Pauses, goes on, and pauses again. */
  const escape = async () => {
    await page.keyboard.press('Escape');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(menu).toBeVisible();
  };
  const ports = (mode: string) => page.evaluate((m) => (window as any)[m].stations.map((s: any) => s.state) as string[], mode);

  // Everything but the automatic loading, which would move the FOUPs by itself.
  await open(page, { ram: 0, owned: all(WEB).filter((id) => !id.startsWith('auto')) });
  await page.click('#play-defense');
  await page.click('#run');
  await page.evaluate(() => {
    const g = (window as any).game;
    g.lots.order('silicon');
    g.startWave();
    for (let i = 0; i < 3; i++) g.zombies.spawn(0.001, 'walker', g.camera.position.clone().set(0, 0, -60 - i * 5));
  });
  await pass(page, 'game', 6);
  expect(await ports('game')).toContain('load');
  const before = { ports: await ports('game'), kills: (await state(page)).kills };
  await press();
  await pass(page, 'game', 1);
  await expect(menu).toBeHidden();
  await expect(page.locator('.weapon[aria-pressed=true]')).toHaveCount(0);
  expect({ ports: await ports('game'), kills: (await state(page)).kills }).toEqual(before);
  expect(await page.evaluate(() => {
    const { weapons } = (window as any).game;
    return ['laser', 'xray', 'litho', 'cryo', 'killall'].filter((w) => !weapons[w].ready);
  })).toEqual([]);

  for (const mode of ['olympics', 'practice']) {
    await escape();
    await page.click(`#play-${mode}`);
    await pass(page, mode as 'olympics' | 'practice', 6);
    const still = await ports(mode);
    expect(still).toContain('load');
    await press();
    await pass(page, mode as 'olympics' | 'practice', 1);
    await expect(menu).toBeHidden();
    expect(await ports(mode)).toEqual(still);
  }
  await escape();
});
