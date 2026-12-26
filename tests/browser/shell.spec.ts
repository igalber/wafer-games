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

test('a banner that has been shown does not come back after a pause', async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  await page.evaluate(() => (window as any).game.startWave());
  const banner = page.locator('#banner'), playing = () => banner.evaluate((b) => b.getAnimations().length);
  await expect(banner).toHaveText('Wave 1');
  expect(await playing()).toBe(1);
  await banner.evaluate((b) => new Promise((done) => { b.addEventListener('animationend', done); b.getAnimations()[0].finish(); }));
  await page.keyboard.press('Escape');
  await expect(page.locator('#menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#menu')).toBeHidden();
  expect(await playing()).toBe(0);
  await page.evaluate(() => (window as any).game.startWave());
  expect(await playing()).toBe(1); // The next one shows.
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

test('Escape pauses and goes on in every mode, and keys without a purpose do nothing', async ({ page }) => {
  const all = (n: WebNode): string[] => [n.id, ...n.next.flatMap(all)];
  const press = async (more: string[] = []) => { for (const key of ['Space', 'Enter', '6', 'a', ...more]) await page.keyboard.press(key); };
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
    await press(['1', '2', '3', '4', '5', 'q', 'w', 'e', 'r', 't']);
    await pass(page, mode as 'olympics' | 'practice', 1);
    await expect(menu).toBeHidden();
    expect(await ports(mode)).toEqual(still);
  }
  await escape();
});

test('zombies stroll and think beside the menu, until a game is started', async ({ page }) => {
  await open(page);
  /** Runs them for a while, and tells where they were and which bubbles did not fit beside the menu. */
  const seen = await page.evaluate(() => {
    const { strollers, zombies, update } = (window as any).game;
    const menu = document.getElementById('menu')!.getBoundingClientRect();
    const thoughts = new Set<string>(), misplaced: string[] = [];
    let blocked = 0, moved = 0;
    const from = zombies.strolling.map((z: any) => z.position.x);
    for (let i = 0; i < 60 * 30; i++) {
      strollers.update(1 / 30);
      update(1 / 30);
      for (const { position: { x, z } } of zombies.strolling) if ((Math.abs(x) < 7 && z > -6) || z < -8) blocked++;
      if (i % 10) continue;
      for (const p of document.querySelectorAll('#thoughts p')) {
        // Not its rectangle, which is still growing.
        const left = parseFloat((p as HTMLElement).style.left), right = left + (p as HTMLElement).offsetWidth;
        thoughts.add(p.textContent!);
        if (left < 0 || right > innerWidth || (right > menu.left && left < menu.right)) misplaced.push(p.textContent!);
      }
    }
    zombies.strolling.forEach((z: any, i: number) => { if (Math.abs(z.position.x - from[i]) > 0.5) moved++; });
    return { count: zombies.strolling.length, moved, blocked, thoughts: thoughts.size, misplaced };
  });
  expect(seen).toMatchObject({ count: 4, blocked: 0, misplaced: [] });
  expect(seen.moved).toBeGreaterThan(0);
  expect(seen.thoughts).toBeGreaterThan(3);
  expect(await state(page)).toMatchObject({ walking: 0 }); // They are not part of the game.

  const strolling = () => page.evaluate(() => (window as any).game.zombies.strolling.length as number);
  await page.click('#play-defense');
  expect(await strolling()).toBe(0);
  await expect(page.locator('#thoughts p')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  expect(await strolling()).toBe(0);
});

test('nobody strolls behind the menu where it fills the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).game.zombies.strolling.length)).toBe(0);
});
