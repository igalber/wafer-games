import type { Page } from '@playwright/test';
import { drawn, expect, framing, loaded as ready, open, pass, state, test } from './game';

/* Runs on both projects: `desktop` plays with the mouse and `phone` with a finger. */

const station = (page: Page) => page.evaluate(() => (window as any).game.stations[0].state as string);
const loaded = (page: Page) => page.evaluate(() => (window as any).game.robot.loaded as number);

/** Where the FOUP of the first port is on screen, or one of its wafers. */
const foupAt = (page: Page) => page.evaluate(() => {
  const g = (window as any).game;
  const { foup } = g.stations[0];
  const target = foup.slots.findLast((s: any) => s.wafer).hit;
  target.updateWorldMatrix(true, false);
  const p = target.getWorldPosition(g.camera.position.clone()).project(g.camera);
  return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
});

async function tap(page: Page, touch: boolean) {
  // What has moved can be hit in its new place once it has been drawn there, as for a player.
  await drawn(page);
  const { x, y } = await foupAt(page);
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

async function swipeUp(page: Page, touch: boolean) {
  const { width, height } = page.viewportSize()!;
  const x = width / 2, ys = [0.8, 0.7, 0.6, 0.5, 0.4].map((k) => k * height);
  if (!touch) {
    await page.mouse.move(x, ys[0]);
    await page.mouse.down();
    for (const y of ys.slice(1)) await page.mouse.move(x, y);
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: ys[0] }] });
  for (const y of ys.slice(1)) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

const ALL = ['port1', 'port2', 'port3', 'laser1', 'xray1', 'litho1', 'cryo1', 'emo1', 'lock1', 'killall1', 'explosive1'];
for (const upgraded of [false, true]) test(`an upright screen is filled, ${upgraded ? 'with all ports and weapons' : 'without upgrades'}`, async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'Only the phone is upright.');
  await open(page);
  if (upgraded) {
    await page.evaluate(async (wanted) => {
      const { WEB } = await import('/src/balance.ts' as string);
      const owned: string[] = [];
      // Every node on the way to the wanted ones.
      const walk = (n: any, way: string[]) => {
        const to = [...way, n.id];
        if (wanted.includes(n.id)) owned.push(...to);
        n.next.forEach((o: any) => walk(o, to));
      };
      walk(WEB, []);
      localStorage['wafer-games.progress-2'] = JSON.stringify({ ram: 0, owned: [...new Set(owned)], stock: {} });
    }, ALL);
    await page.reload();
    await ready(page);
  }
  const { width, height } = page.viewportSize()!;
  for (const [mode, button] of [['game', '#play-defense'], ['practice', '#play-practice'], ['olympics', '#play-olympics']] as const) {
    if (mode !== 'game') await page.click('#pause');
    await page.click(button);
    if (mode === 'game' && upgraded) await page.click('#run'); // Without RAM there is no web before the run.
    await pass(page, mode, 3);
    const f = await framing(page, mode);
    const above = mode !== 'game' ? 62 : upgraded ? 180 : 120;
    expect(f.far, `${mode}: the far end is right below the numbers`).toBeGreaterThanOrEqual(above);
    expect(f.far).toBeLessThan(above + 20);
    expect(f.left).toBeGreaterThanOrEqual(0);
    expect(f.right).toBeLessThanOrEqual(width);
    const weapons = mode === 'game' && upgraded;
    const floor = weapons ? (await page.locator('#laser').boundingBox())!.y : height;
    expect(f.low, `${mode}: the ports are clear of the buttons`).toBeLessThan(floor - 40);
    expect(f.low, `${mode}: the ports are low`).toBeGreaterThan(height * (weapons ? 0.68 : 0.72));
    if (weapons) for (const id of ['laser', 'cryo', 'emo', 'killall', 'litho', 'lock', 'xray']) {
      const b = (await page.locator(`#${id}`).boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(width);
      expect(b.y).toBeGreaterThan(height * 0.8);
    }
  }
});

test('load, open, pick and toss by hand', { tag: '@critical' }, async ({ page, hasTouch }) => {
  const touch = !!hasTouch;
  await open(page);
  await page.click('#play-defense');
  await pass(page, 'game', 6);
  expect(await station(page)).toBe('load');
  await tap(page, touch);
  await expect.poll(() => station(page)).not.toBe('load');
  await pass(page, 'game', 6);
  expect(await station(page)).toBe('closed');
  await tap(page, touch);
  await expect.poll(() => station(page)).not.toBe('closed');
  await pass(page, 'game', 4);
  expect(await station(page)).toBe('open');
  expect((await state(page)).phase).toBe('ready');

  await tap(page, touch);
  await pass(page, 'game', 3);
  expect(await loaded(page)).toBe(0);
  expect((await state(page)).phase).toBe('wave'); // The first wafer brings the zombies.

  await swipeUp(page, touch);
  await pass(page, 'game', 1);
  expect(await loaded(page)).toBe(-1);
});
