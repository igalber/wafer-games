import { expect, type Page, test as base } from '@playwright/test';

/* The dev build exposes `window.game` (Zombie attack), `window.olympics` and `window.practice`; see the end of their files. */

/** `test` with repeatable randomness, which fails when the page reports an error (a shader that does not compile included). */
export const test = base.extend<{ watch: void; graphics: boolean }>({
  /** Off in the fast suite: everything runs, shaders are compiled too, but nothing is drawn. */
  graphics: [true, { option: true }],
  watch: [async ({ page, graphics }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    if (!graphics) await page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype;
      for (const draw of ['clear', 'drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced', 'drawRangeElements'] as const) gl[draw] = () => {};
    });
    await page.addInitScript(() => {
      // WebGL is drawn on the CPU here, and its cost follows the number of pixels. A coarse picture keeps the layout and leaves time for the game.
      Object.defineProperty(window, 'devicePixelRatio', { get: () => 0.2 });
      let s = 12345;
      Math.random = () => { // mulberry32
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
      };
    });
    await use();
    expect(errors, 'errors on the page').toEqual([]);
  }, { auto: true }],
});
export { expect };

/** Waits until the page has drawn what it shows now. */
export const drawn = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Opens the page with this progress saved. */
export async function open(page: Page, saved?: { ram: number; owned: string[] }) {
  // Only if there is none yet, so that a reload keeps what the game saved.
  if (saved) await page.addInitScript((s) => { localStorage['wafer-games.progress'] ??= s; }, JSON.stringify(saved));
  await page.goto('/');
  await loaded(page);
}

/** Waits until the loading screen is gone; `window.game` does not exist before that. Also needed after a reload. */
export async function loaded(page: Page) {
  const t0 = Date.now();
  await expect(page.locator('#loading')).toHaveCount(0, { timeout: 100_000 });
  const waited = Date.now() - t0;
  const m = await page.evaluate(() => {
    const at = (n: string, i = 0) => Math.round(performance.getEntriesByName(n)[i]?.startTime ?? -1);
    const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    return { loadEvent: Math.round(nav.loadEventEnd), boot: at('boot'), drawn: at('drawn'), fetched: at('imports-fetched'), evaluated: at('modules-evaluated'), main: at('main-done'), compiled: at('compiled'),
      f1s: at('frame-start'), f1e: at('frame-end'), f4e: at('frame-end', 3), ready: at('ready'), lastRes: Math.round(Math.max(...res.map((r) => r.responseEnd))), nres: res.length, now: Math.round(performance.now()) };
  });
  const i = base.info();
  console.log(`LOADTIME ${JSON.stringify({ test: i.title.slice(0, 40), project: i.project.name, worker: i.workerIndex, waited, ...m })}`);
  await expect(page.locator('#menu')).toBeVisible();
}

/**
 * Plays a mode faster than real time: presses the "next step" key every few frames until the given element shows, or the time is up.
 * Returns the seconds played.
 */
export const play = (page: Page, mode: 'game' | 'olympics', until: string, seconds: number) => page.evaluate(async ({ mode, until, seconds }) => {
  const g = (window as any)[mode];
  const step = () => (mode === 'game' ? g.autoStep() : g.key(' '));
  const shown = () => !document.querySelector<HTMLElement>(until)!.hidden;
  let t = 0;
  for (let i = 0; t < seconds && !shown(); i++, t += 1 / 30) {
    if (i % 6 === 0) step();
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
