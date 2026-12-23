import type { Page } from '@playwright/test';
import { drawn, expect, open, pass, state, test } from './game';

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

test('load, open, pick and toss by hand', { tag: '@critical' }, async ({ page, hasTouch }) => {
  const touch = !!hasTouch;
  await open(page);
  await page.click('#play-defense');
  await page.click('#run');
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
