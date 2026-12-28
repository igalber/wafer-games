import { expect, type Page, test as base } from '@playwright/test';

/* The dev build exposes `window.game` (Zombie attack), `window.olympics` and `window.practice`; see the end of their files. */

/** Makes randomness repeatable and drawing cheap, and returns the errors that the page reports from now on. */
async function prepare(page: Page, graphics: boolean) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} ${m.location().url}`.trim()); });
  if (!graphics) await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    for (const draw of ['clear', 'drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced', 'drawRangeElements'] as const) gl[draw] = () => {};
  });
  // Asked for with every run. A test of the World board gives a real answer instead.
  for (const signs of ['ticket', 'receipt']) await page.route(`**/api/${signs}`, (route) => route.fulfill({ json: {} }));
  // Everything is saved by the fresh start, but in the tests of its beginning.
  await page.addInitScript(() => { try { localStorage['wafer-games.fresh-start'] ??= 'done'; } catch { /* a page without storage */ } });
  await page.addInitScript(() => {
    // Several browsers draw at once, and the cost follows the number of pixels. A coarse picture keeps the layout and leaves time for the game.
    Object.defineProperty(window, 'devicePixelRatio', { get: () => 0.2 });
    let s = 12345;
    Math.random = () => { // mulberry32
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
  });
  return errors;
}

/** `test` with repeatable randomness, which fails when the page reports an error (a shader that does not compile included). */
export const test = base.extend<{ watch: void; graphics: boolean; other: Page; tab: Page }>({
  /** Off in the fast suite: everything runs, shaders are compiled too, but nothing is drawn. */
  graphics: [true, { option: true }],
  watch: [async ({ page, graphics }, use) => {
    const errors = await prepare(page, graphics);
    await use();
    expect(errors, 'errors on the page').toEqual([]);
  }, { auto: true }],
  /** A page on another device, which shares nothing with `page`. */
  other: async ({ browser, baseURL, viewport, graphics }, use) => {
    const context = await browser.newContext({ baseURL, viewport });
    const page = await context.newPage(), errors = await prepare(page, graphics);
    await use(page);
    await context.close();
    expect(errors, 'errors on the other device').toEqual([]);
  },
  /** Another tab of the same browser as `page`, with the same storage. */
  tab: async ({ page, graphics }, use) => {
    const tab = await page.context().newPage(), errors = await prepare(tab, graphics);
    await use(tab);
    expect(errors, 'errors in the other tab').toEqual([]);
  },
});
export { expect };

/** Waits until the page has drawn what it shows now. */
export const drawn = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Makes the page believe that this server is the public address, and answers what it asks for there. */
export async function atSite(page: Page, totals: unknown = { shattered: 0, bonked: 0 }) {
  await page.route('**/api/diagnostics', (route) => route.fulfill({ status: 204 }));
  await page.route('**/api/totals', (route) => route.fulfill({ json: totals }));
  // Before the game's scripts, which are deferred.
  await page.addInitScript(() => document.addEventListener('readystatechange', () => {
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', `${location.origin}/`);
  }, { once: true }));
}

/** Opens the page with this progress saved. */
export async function open(page: Page, saved?: { ram: number; owned: string[]; stock?: Record<string, number> }) {
  // Only if there is none yet, so that a reload keeps what the game saved.
  if (saved) await page.addInitScript((s) => { localStorage['wafer-games.progress-3'] ??= s; }, JSON.stringify({ stock: {}, ...saved }));
  await page.goto('/');
  await loaded(page);
}

/** Waits until the loading screen is gone; `window.game` does not exist before that. Also needed after a reload. */
export async function loaded(page: Page) {
  // Compiling the shaders and drawing the first frames on the CPU took up to 13 s on the CI machines measured, and slower ones pass 20 s.
  await expect(page.locator('#loading')).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator('#menu')).toBeVisible();
}

/**
 * Plays a mode faster than real time: takes the next step every few frames until the given element shows, or the time is up.
 * Returns the seconds played.
 */
export const play = (page: Page, mode: 'game' | 'olympics', until: string, seconds: number) => page.evaluate(async ({ mode, until, seconds }) => {
  const g = (window as any)[mode];
  const shown = () => !document.querySelector<HTMLElement>(until)!.hidden;
  let t = 0;
  for (let i = 0; t < seconds && !shown(); i++, t += 1 / 30) {
    if (i % 6 === 0) g.autoStep();
    g.update(1 / 30);
    for (let k = 0; k < 8; k++) await null; // Lets the sequences advance.
  }
  return t;
}, { mode, until, seconds });

/** Lets time pass without touching anything. */
export const pass = (page: Page, mode: 'game' | 'olympics' | 'practice', seconds: number) => page.evaluate(async ({ mode, seconds }) => {
  for (let t = 0; t < seconds; t += 1 / 30) {
    (window as any)[mode].update(1 / 30);
    for (let k = 0; k < 8; k++) await null;
  }
}, { mode, seconds });

export const state = (page: Page) => page.evaluate(() => (window as any).game.state as {
  phase: string; wave: number; score: number; earned: number; kills: number; bonked: number; horde: number; toSpawn: number; walking: number;
});

/** Screen heights in pixels: a head at the far end, and the lowest corner of the load ports' tables; and how wide those reach. */
export const framing = (page: Page, mode: 'game' | 'olympics' | 'practice') => page.evaluate((mode) => {
  const g = (window as any)[mode];
  g.camera.updateMatrixWorld();
  const at = (x: number, y: number, z: number, parent?: any) => {
    const p = g.camera.position.clone().set(x, y, z);
    if (parent) { parent.updateWorldMatrix(true, false); p.applyMatrix4(parent.matrixWorld); }
    p.project(g.camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  };
  const tables = g.stations.flatMap((s: any) => [-1, 1].map((z) => at(-5.4, 1.6, z, s.root)));
  return { far: at(0, 5, -105).y, low: Math.max(...tables.map((p: any) => p.y)), left: Math.min(...tables.map((p: any) => p.x)), right: Math.max(...tables.map((p: any) => p.x)) };
}, mode);
