import type { Page } from '@playwright/test';
import { drawn, expect, open, pass, state, test } from './game';

/* Closing toasts and tips. Runs on both projects: `desktop` with the mouse and `phone` with a finger. */

type Point = { x: number; y: number };
const TIP = '#hint', LOAD = 'Tap the FOUP to load it';

async function swipe(page: Page, touch: boolean, from: Point, to: Point) {
  await drawn(page);
  const way = [0.25, 0.5, 0.75, 1].map((k) => ({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }));
  if (!touch) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (const p of way) await page.mouse.move(p.x, p.y);
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (const p of way) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function tap(page: Page, touch: boolean, { x, y }: Point) {
  await drawn(page);
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}
async function middle(page: Page, selector: string) {
  const b = (await page.locator(selector).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
/** Puts the tip or the toasts there, above whatever the game shows at that place. */
const cover = (page: Page, selector: string, { x, y }: Point) => page.addStyleTag({
  content: `${selector} { position: fixed !important; left: ${x}px !important; top: ${y}px !important; right: auto !important; bottom: auto !important; transform: translate(-50%, -50%) !important; }`,
});
/** Counts what the game gets to feel. */
const watch = (page: Page) => page.evaluate(() => {
  (window as any).felt = 0;
  for (const type of ['pointerdown', 'pointerup']) document.getElementById('scene')!.addEventListener(type, () => (window as any).felt++);
});
const felt = (page: Page) => page.evaluate(() => (window as any).felt as number);
const port = (page: Page) => page.evaluate(() => (window as any).game.stations[0].state as string);
const held = (page: Page) => page.evaluate(() => (window as any).game.robot.loaded as number);
const foup = (page: Page) => page.evaluate(() => {
  const g = (window as any).game, target = g.stations[0].foup.slots.findLast((s: any) => s.wafer).hit;
  target.updateWorldMatrix(true, false);
  const p = target.getWorldPosition(g.camera.position.clone()).project(g.camera);
  return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
});
/** Zombie attack with a wafer on the gripper. */
async function holding(page: Page) {
  await open(page);
  await page.click('#play-defense');
  await pass(page, 'game', 6);
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => (window as any).game.autoStep());
    await pass(page, 'game', 5);
  }
  expect(await held(page)).toBe(0);
  await expect(page.locator(TIP)).toContainText('Swipe toward a zombie');
}
const award = (page: Page, ...ids: string[]) => page.evaluate(async (ids) => {
  const { award } = await import('/src/achievements.ts' as string);
  for (const id of ids) award(id);
}, ids);

for (const how of ['tap', 'swipe'] as const) {
  test(`a ${how} closes one toast, and the next one appears`, async ({ page, hasTouch }) => {
    await open(page);
    await page.addStyleTag({ content: '.toast { animation-duration: 60s !important; }' }); // They must not run out by themselves.
    await page.click('#play-defense');
    await pass(page, 'game', 6);
    expect(await port(page)).toBe('load');
    const at = await foup(page);
    await cover(page, '#toasts', at);
    await watch(page);
    await award(page, 'dual-arm', 'sil3');
    const toast = page.locator('.toast');
    await expect(toast).toContainText('Dual Damascene');
    if (how === 'tap') await tap(page, !!hasTouch, at);
    else await swipe(page, !!hasTouch, at, { x: at.x + 90, y: at.y });
    await expect(toast).not.toContainText('Dual Damascene', { timeout: 5000 });
    await expect(toast).toHaveCount(1);
    await expect(toast).toBeVisible();
    await tap(page, !!hasTouch, at);
    await expect(toast).toHaveCount(0, { timeout: 5000 });
    await pass(page, 'game', 1);
    expect(await felt(page)).toBe(0);
    expect(await port(page)).toBe('load');
    // The place is free again.
    await tap(page, !!hasTouch, at);
    await expect.poll(() => port(page)).not.toBe('load');
  });
}

test('a tap closes the tip over a FOUP, and leaves the FOUP alone', async ({ page, hasTouch }) => {
  await open(page);
  await page.click('#play-defense');
  await pass(page, 'game', 6);
  const at = await foup(page), tip = page.locator(TIP);
  await cover(page, TIP, at);
  await watch(page);
  await expect(tip).toHaveText(LOAD);
  await tap(page, !!hasTouch, at);
  await expect(tip).toBeHidden({ timeout: 5000 });
  await pass(page, 'game', 2);
  await expect(tip).toHaveText(LOAD); // Still written, but not shown.
  await expect(tip).toBeHidden();
  expect(await felt(page)).toBe(0);
  expect(await port(page)).toBe('load');

  await tap(page, !!hasTouch, at);
  await expect.poll(() => port(page)).not.toBe('load');
  await pass(page, 'game', 6);
  await expect(tip).toHaveText('Tap the FOUP to open it'); // Another one.
  await expect(tip).toBeVisible();
  // Closing one is not the option.
  await expect(page.locator('#hud')).not.toHaveClass(/no-tips/);
  await expect(page.locator('#hide-tips')).not.toBeChecked();
});

test('a swipe that begins on the tip closes it, and tosses nothing', async ({ page, hasTouch }) => {
  await holding(page);
  await watch(page);
  const { width, height } = page.viewportSize()!, tip = page.locator(TIP);
  await expect(page.locator('#swipe')).toBeVisible();
  const from = await middle(page, TIP);
  await swipe(page, !!hasTouch, from, { x: from.x, y: from.y - height * 0.4 });
  await expect(tip).toBeHidden({ timeout: 5000 });
  await expect(page.locator('#swipe')).toBeHidden();
  await pass(page, 'game', 1);
  expect(await felt(page)).toBe(0);
  expect(await held(page)).toBe(0);
  expect((await state(page)).phase).toBe('wave');

  await swipe(page, !!hasTouch, { x: width / 2, y: height * 0.8 }, { x: width / 2, y: height * 0.4 });
  await pass(page, 'game', 1);
  expect(await held(page)).toBe(-1);
});

test('a swipe that only crosses the tip tosses the wafer, and leaves the tip', async ({ page, hasTouch }) => {
  await holding(page);
  const { width, height } = page.viewportSize()!, x = width / 2;
  await cover(page, TIP, { x, y: height * 0.6 });
  await swipe(page, !!hasTouch, { x, y: height * 0.8 }, { x, y: height * 0.4 });
  expect(await page.locator(TIP).evaluate((e) => [e.classList.contains('dismissed'), e.style.translate])).toEqual([false, '']);
  await pass(page, 'game', 1);
  expect(await held(page)).toBe(-1);
});

test('a closed tip comes back only after a different one', async ({ page, hasTouch }) => {
  await open(page);
  await page.click('#play-practice');
  await pass(page, 'practice', 6);
  const tip = page.locator(TIP);
  await expect(tip).toHaveText(LOAD);
  await tap(page, !!hasTouch, await middle(page, TIP));
  await expect(tip).toBeHidden({ timeout: 5000 });
  // Written here within one frame, as the running game writes its own.
  const shown = await page.evaluate(async (load) => {
    const { tell } = await import('/src/dismiss.ts' as string), e = document.getElementById('hint')!;
    return [[''], [load], ['Wafer', 'Wafer'], [load], ['Tap a wafer'], [load]].map(([text, label]) => {
      tell(text, label);
      return getComputedStyle(e).display !== 'none';
    });
  }, LOAD);
  expect(shown).toEqual([false, false, true, false, true, true]);
});

test('the tip about the overhead carrier closes, and does not keep a swipe from the carrier', async ({ page, hasTouch }) => {
  await open(page);
  await page.click('#play-defense');
  // Stops the clock of the page, but not the input, which a pause would.
  await page.evaluate(async () => {
    const { renderer } = await import('/src/stage.ts' as string);
    renderer.setAnimationLoop(null);
  });
  const at = await page.evaluate(async () => {
    const g = (window as any).game, { oht } = g, near = () => oht.targets.find((c: any) => c.line === 0);
    const step = async () => { g.update(1 / 60); for (let k = 0; k < 8; k++) await null; };
    g.startRun();
    g.wave = 5;
    g.startWave();
    oht.turns = 0;
    for (let i = 0; i < 900 && !(g.robot.loaded >= 0 && near()); i++) {
      if (i % 10 === 0 && g.robot.loaded < 0) g.autoStep();
      await step();
    }
    for (let i = 0; i < 60; i++) await step(); // Until the robot is ready.
    Object.assign(near(), { x: 0, speed: 0.001 });
    g.update(0);
    g.camera.updateMatrixWorld();
    const p = oht.ahead(near(), 0, g.camera.position.clone()).project(g.camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  });
  const tip = page.locator(TIP), from = { x: at.x, y: page.viewportSize()!.height * 0.75 };
  const carriers = () => page.evaluate(() => (window as any).game.oht.down as number);
  await expect(tip).toHaveText('Swipe through the overhead carrier to drop it');
  await cover(page, TIP, at);
  await tap(page, !!hasTouch, at);
  await expect(tip).toBeHidden({ timeout: 5000 });
  expect(await held(page)).toBe(0);
  expect(await carriers()).toBe(0);

  // Another one in front of it.
  await page.evaluate(async () => (await import('/src/dismiss.ts' as string)).tell('Another tip'));
  await expect(tip).toBeVisible();
  await swipe(page, !!hasTouch, from, at);
  await expect(tip).not.toHaveClass(/dismissed/);
  await pass(page, 'game', 0.75);
  expect(await held(page)).toBe(-1);
  expect(await carriers()).toBe(1);
});
