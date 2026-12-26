import type { Page } from '@playwright/test';
import { expect, open, pass, state, test } from './game';

/* Overhead carriers that cross the corridor: a wafer knocks them down, onto whoever is below. */

const earned = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('wafer-games.achievements-2') ?? '{}').done ?? []) as string[]);
/** What there is of the crossing, on its rail and off it. */
const crossing = (page: Page, mode: 'game' | 'olympics') => page.evaluate((mode) => {
  const c = (window as any)[mode].crossing;
  return { on: c.on as boolean, car: !!c.car, falling: c.falling.length as number, pieces: c.pieces as number };
}, mode);
const NOTHING = { on: false, car: false, falling: 0, pieces: 0 };

/** Opens a mode and pauses it, so that time passes only when a test says so. */
async function begin(page: Page, mode: 'defense' | 'olympics') {
  await open(page);
  await page.click(`#play-${mode}`);
  await page.keyboard.press('Escape');
}
/** Starts this wave of a new run, whose own zombies come late, and has a carrier over the middle. Zombies stand at these places along it. */
async function wave(page: Page, n: number, zombies: number[] = []) {
  await page.evaluate(({ n, zombies }) => {
    const g = (window as any).game;
    g.startRun();
    g.wave = n;
    g.startWave();
    for (const x of zombies) g.zombies.spawn(0.001, 'walker', g.camera.position.clone().set(x, 0, g.crossing.z));
  }, { n, zombies });
}
/** Lets the carrier on the rail fall by a wafer that touches it, when it is over x. */
const knock = (page: Page, mode: 'game' | 'olympics', x: number) => page.evaluate(({ mode, x }) => {
  const { crossing, camera } = (window as any)[mode];
  crossing.car.x = x;
  crossing.car.speed = 0.001;
  return crossing.hit(crossing.ahead(0, camera.position.clone())) as boolean;
}, { mode, x });

test('they come from wave 5 on, one after another, and never in Practice', async ({ page }) => {
  await begin(page, 'defense');
  await wave(page, 4);
  await pass(page, 'game', 4);
  expect(await crossing(page, 'game')).toEqual(NOTHING);
  await wave(page, 5);
  await pass(page, 'game', 3);
  expect(await crossing(page, 'game')).toMatchObject({ on: true, car: true });

  // It goes from one side to the other, leaves, and another one comes from there.
  const way = await page.evaluate(async () => {
    const g = (window as any).game, seen: number[] = [];
    g.zombies.clear();
    for (let t = 0; t < 40 && seen.length < 2; t += 1 / 30) {
      g.crossing.traffic.update(1 / 30); // It gives way to those.
      g.crossing.update(1 / 30);
      const speed = Math.sign(g.crossing.car?.speed ?? 0);
      if (speed && speed !== seen.at(-1)) seen.push(speed);
    }
    return seen;
  });
  expect(way).toHaveLength(2);
  await page.click('#play-practice');
  expect(await page.evaluate(() => 'crossing' in (window as any).practice)).toBe(false);
  expect(await crossing(page, 'game')).toEqual(NOTHING);
});

for (const [how, past] of [['ends on', 0], ['flicks on through', 1]] as const) test(`a swipe that ${how} the carrier knocks it down, and it bonks everyone below`, async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  // Stops the clock of the page, but not the input, which a pause would.
  await page.evaluate(async () => {
    const { renderer } = await import(/* @vite-ignore */ String('/src/stage.ts'));
    renderer.setAnimationLoop(null);
  });
  await wave(page, 5, [-1.2, 1.2, 7.5]);
  const at = await page.evaluate(async () => {
    const g = (window as any).game;
    for (let i = 0; i < 900 && !(g.robot.loaded >= 0 && g.crossing.car); i++) {
      if (i % 10 === 0 && g.robot.loaded < 0) g.autoStep();
      g.update(1 / 60);
      for (let k = 0; k < 8; k++) await null;
    }
    for (let i = 0; i < 60; i++) { g.update(1 / 60); for (let k = 0; k < 8; k++) await null; }
    // Where it gets while the wafer flies and it falls.
    g.crossing.car.x = -Math.sign(g.crossing.car.speed) * 3.5;
    g.update(0);
    g.camera.updateMatrixWorld();
    const p = g.crossing.ahead(0, g.camera.position.clone()).project(g.camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  });
  const before = await state(page);
  await page.mouse.move(640, 560);
  await page.mouse.down();
  // Up to it, or as much again beyond, as a thumb does.
  await page.mouse.move(at.x + (at.x - 640) * past * 0.6, at.y + (at.y - 560) * past * 0.6, { steps: 4 });
  await page.mouse.up();
  await pass(page, 'game', 0.75);
  expect(await crossing(page, 'game')).toMatchObject({ car: false, falling: 1 });
  expect((await state(page)).bonked).toBe(before.bonked);
  await pass(page, 'game', 0.8);
  const after = await state(page);
  expect(after.bonked).toBe(before.bonked + 2); // Not the one at the side.
  expect(after.score).toBeGreaterThan(before.score);
  expect(after.earned).toBeGreaterThan(before.earned);
  expect(await earned(page)).toContain('oht-zombie');
  expect(await earned(page)).not.toContain('oht-worker');
  // The wreck is cleared away.
  await pass(page, 'game', 2.4);
  expect(await crossing(page, 'game')).toMatchObject({ falling: 0, pieces: 0 });
});

test('a boss only loses some health, and a drop on nobody earns nothing', async ({ page }) => {
  await begin(page, 'defense');
  await wave(page, 10);
  await pass(page, 'game', 3);
  expect(await knock(page, 'game', 0)).toBe(true);
  await pass(page, 'game', 1);
  expect((await state(page)).bonked).toBe(0);
  expect(await earned(page)).not.toContain('oht-zombie');

  await wave(page, 10);
  await pass(page, 'game', 3);
  const lost = await page.evaluate(() => {
    const g = (window as any).game, { boss } = g;
    boss.position.set(0, 0, g.crossing.z);
    return boss.hp as number;
  });
  await knock(page, 'game', 0);
  await pass(page, 'game', 1);
  expect(lost - await page.evaluate(() => (window as any).game.boss.hp as number)).toBe(9);
});

test('nothing is left hanging or falling after a new run or another mode', async ({ page }) => {
  await begin(page, 'defense');
  for (const leave of ['run', 'mode'] as const) {
    await wave(page, 6);
    await pass(page, 'game', 3);
    await knock(page, 'game', 0);
    await pass(page, 'game', 0.2);
    expect(await crossing(page, 'game')).toMatchObject({ falling: 1 });
    if (leave === 'run') await page.evaluate(() => (window as any).game.startRun());
    else await page.click('#play-olympics');
    expect(await crossing(page, 'game')).toEqual(NOTHING);
  }
  await page.keyboard.press('Escape');
  await pass(page, 'olympics', 3);
  await knock(page, 'olympics', 0);
  await pass(page, 'olympics', 0.2);
  await page.click('#play-practice');
  expect(await crossing(page, 'olympics')).toEqual(NOTHING);
});

/** Throws at the carrier in Olympics, with colleagues standing at these places below it. */
const throwAt = (page: Page, people: number[], lane = false) => page.evaluate(async ({ people, lane }) => {
  const g = (window as any).olympics, { crossing, traffic, crew } = g;
  const step = async () => { g.update(1 / 60); for (let k = 0; k < 8; k++) await null; };
  for (let i = 0; i < 1500 && !(g.state.state === 'held' && crossing.car); i++) {
    if (i % 10 === 0 && g.state.state === 'port') g.autoStep();
    await step();
  }
  const z = crossing.z;
  // Everyone else stays out of the way.
  crew.working.forEach((p: any, i: number) => { p.root.position.set(people[i] ?? 9, 0, i < people.length ? z : p.root.position.z); });
  if (lane) {
    crossing.car.x = 9;
    crossing.car.speed = 0.001;
    const car = traffic.cars.find((c: any) => c.loaded);
    Object.assign(car, { x: 0, z: z - 5, speed: -0.001 });
  } else Object.assign(crossing.car, { x: 0, speed: 0.001 });
  crew.update = () => {}; // They stand still.
  g.toss(0.75, 0.85, 0);
  for (let i = 0; i < 240 && g.state.state !== 'landed'; i++) await step();
  const hit = { ...g.state, falling: crossing.falling.length };
  for (let i = 0; i < 90; i++) await step();
  return { hit, after: g.state };
}, { people, lane });

test('in Olympics it hurts the people below, each for the usual penalty', async ({ page }) => {
  await begin(page, 'olympics');
  const { hit, after } = await throwAt(page, [-1.5, 1.5]);
  expect(hit).toMatchObject({ falling: 1, total: 0, injured: 0 });
  expect(after).toMatchObject({ total: -40, injured: 2, best: 0 });
  await expect(page.locator('#result')).toContainText('Your carrier hurt 2 people');
  expect(await earned(page)).toContain('oht-worker');
  expect(await earned(page)).not.toContain('oht-zombie');
});

test('in Olympics, with nobody below, the throw counts up to the carrier', async ({ page }) => {
  await begin(page, 'olympics');
  const { after } = await throwAt(page, []);
  expect(after.injured).toBe(0);
  expect(after.total).toBeGreaterThan(13);
  expect(after.total).toBeLessThan(15);
  expect(after.best).toBe(after.total);
  expect(await earned(page)).not.toContain('oht-worker');
});

test('in Olympics the carriers along the corridor fall too', async ({ page }) => {
  await begin(page, 'olympics');
  const { hit, after } = await throwAt(page, [], true);
  expect(hit.falling).toBe(1);
  expect(after.total).toBeGreaterThan(14);
});

test('the crossing stays cheap', async ({ page }) => {
  await begin(page, 'defense');
  await wave(page, 5);
  await pass(page, 'game', 3);
  const cost = await page.evaluate(async () => {
    const { renderer, scene, camera } = await import(/* @vite-ignore */ String('/src/stage.ts'));
    const { crossing } = (window as any).game;
    renderer.setAnimationLoop(null);
    const count = () => { renderer.render(scene, camera); return { calls: renderer.info.render.calls as number, triangles: renderer.info.render.triangles as number }; };
    const all = count();
    crossing.root.visible = false;
    const without = count();
    return { calls: all.calls - without.calls, triangles: all.triangles - without.triangles };
  });
  expect(cost.calls).toBeGreaterThan(3); // It is there.
  expect(cost.calls).toBeLessThan(13);
  expect(cost.triangles).toBeLessThan(8_000);
});
