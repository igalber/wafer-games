import type { Page } from '@playwright/test';
import { SHRINK_FROM, WEB, type WebNode } from '../../src/balance';
import { expect, loaded, test } from './game';

/* What shows of the technology nodes outside the upgrades: their achievements, the node of each result, and the shared picture. */

const all = (n: WebNode): string[] => [n.id, ...n.next.flatMap(all)], ids = all(WEB);
/** So many upgrades on a node, the second load port among them, which tells a later node. */
const owned = (count: number, node = 0) => ['port1', ...ids.filter((id) => id !== 'port1')].slice(0, count).map((id) => (node ? `n${node}-${id}` : id));
const run = (wave: number, upgrades: number, at = 5) => ({ at, score: 900 + at, wave, kills: 40, ram: 30, upgrades });

async function start(page: Page, items: Record<string, unknown> = {}) {
  await page.addInitScript((items) => {
    if (sessionStorage.given) return;
    sessionStorage.given = 'yes';
    for (const [key, value] of Object.entries(items)) localStorage[`wafer-games.${key}`] = JSON.stringify(value);
  }, items);
  await page.goto('/');
  await loaded(page);
}
/** The player has been told of the Night Shift, which opens at this depth. */
const saved = (count: number, node = 0, wave = 25) => ({ 'progress-3': { ram: 0, owned: owned(count, node), stock: {}, wave }, 'night-told': 1 });
const earned = (page: Page) => page.evaluate(() => (JSON.parse(localStorage['wafer-games.achievements-2'] ?? '{}').done ?? []) as string[]);
const nodeBadges = async (page: Page) => (await earned(page)).filter((id) => ['breakthrough', 'n14', 'pq', 'dfm', 'respin'].includes(id)).sort();

/** Clears this wave of a new run, without a toss. */
async function clear(page: Page, wave: number) {
  await page.click('#play-defense');
  await page.click('#run');
  await page.evaluate(async (wave) => {
    const g = (window as any).game;
    g.wave = wave;
    g.startWave();
    for (let i = 0; g.state.phase === 'wave' && i < 30_000; i++) {
      g.zombies.clear();
      g.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
  }, wave);
  expect(await page.evaluate(() => (window as any).game.state.phase)).toBe('cleared');
}
/** A zombie reaches the robot. */
async function lose(page: Page) {
  await page.evaluate(async () => {
    const g = (window as any).game;
    g.startWave(); // Or the first one waits for a wafer.
    g.zombies.spawn(0.001, 'walker', g.camera.position.clone().set(0, 0, -0.5));
    for (let i = 0; g.state.phase !== 'over' && i < 600; i++) {
      g.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
  });
  await expect(page.locator('#over')).toBeVisible();
}

for (const [name, count, node, wave, got] of [
  ['the last wave before it brings nothing', 89, 0, SHRINK_FROM - 1, []],
  ['with every upgrade it is no breakthrough', 90, 0, SHRINK_FROM, []],
  ['one upgrade short it is a breakthrough', 89, 0, SHRINK_FROM, ['breakthrough']],
  ['after a shrink the process is qualified', 90, 1, SHRINK_FROM, ['n14', 'pq']],
  ['wave 10 after a shrink with 35 upgrades', 35, 1, 10, ['dfm', 'n14']],
  ['wave 10 after a shrink with 36 upgrades', 36, 1, 10, ['n14']],
  ['wave 9 after a shrink with 35 upgrades', 35, 1, 9, ['n14']],
  ['wave 10 with few upgrades but no shrink', 35, 0, 10, []],
] as const) {
  test(name, async ({ page }) => {
    await start(page, saved(count, node));
    await clear(page, wave);
    expect(await nodeBadges(page)).toEqual(got);
  });
}

test('with a cheat none of them is earned', async ({ page }) => {
  await start(page, saved(35, 1));
  await page.evaluate(async () => {
    (window as any).game.progress.cheat('immortal');
    const { moved } = await import('/src/achievements.ts' as string);
    moved(1);
  });
  await clear(page, 10);
  expect(await nodeBadges(page)).toEqual(['n14']); // Granted on loading, for being there.
});

test('going back counts for those who have moved, and their toasts wait for the animation', async ({ page }) => {
  await start(page, saved(1));
  const moved = (to: number) => page.evaluate(async (to) => (await import('/src/achievements.ts' as string)).moved(to), to);
  await moved(0);
  expect(await nodeBadges(page)).toEqual([]);
  await page.evaluate(() => { void (window as any).shrink.play(0, 1); });
  await moved(1);
  await moved(0);
  expect(await nodeBadges(page)).toEqual(['n14', 'respin']);
  await expect(page.locator('#shrink')).toBeVisible();
  await expect(page.locator('#toasts > *')).toHaveCount(0);
  await expect(page.locator('#shrink')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('#toasts')).toContainText('Die Shrink');
});

test('a run from before that cleared wave 30 without every upgrade counts, without a toast', async ({ page }) => {
  const scores = (...runs: ReturnType<typeof run>[]) => ({ runs, throws: [], streaks: [] });
  await start(page, { 'scores-2': scores(run(SHRINK_FROM, 5, 1), run(SHRINK_FROM + 1, 90, 2), run(SHRINK_FROM + 1, 190, 3)) });
  expect(await nodeBadges(page)).toEqual([]);
  await page.evaluate((scores) => { localStorage['wafer-games.scores-2'] = scores; }, JSON.stringify(scores(run(SHRINK_FROM + 1, 89))));
  await page.reload();
  await loaded(page);
  expect(await nodeBadges(page)).toEqual(['breakthrough']);
  await expect(page.locator('#toasts > *')).toHaveCount(0);
});

/** What the pages say of nodes: the achievements and their count, and the labels in the lists. */
async function shown(page: Page) {
  await page.click('#open-badges');
  const badges = { count: await page.locator('#badge-count').textContent(), group: await page.locator('#badges h2', { hasText: 'nodes' }).count() };
  await page.keyboard.press('Escape');
  await page.click('#open-scores');
  const labels = await page.locator('#scores .node').allTextContents(), best = await page.locator('#scores h2', { hasText: 'Best on each node' }).count();
  await page.keyboard.press('Escape');
  return { ...badges, labels: [...new Set(labels)].sort(), best };
}

test('nothing of the nodes is shown before wave 20 is cleared', async ({ page }) => {
  await start(page, { ...saved(3, 0, 20), 'scores-2': { runs: [run(20, 3)], throws: [], streaks: [] }, nights: { nights: [[7, 90, 12]] } });
  expect(await shown(page)).toEqual({ count: '1 of 54', group: 0, labels: [], best: 0 });
  expect(await page.evaluate(() => (window as any).game.scores.rows.nights.length)).toBe(1);
  await page.evaluate(() => (window as any).game.progress.reach(21));
  await page.reload(); // The count on the menu is written when the menu opens.
  await loaded(page);
  expect(await shown(page)).toEqual({ count: '1 of 59', group: 1, labels: ['28 nm'], best: 0 });
});

test('each result keeps the node on which it began, and the best of each is listed', async ({ page }) => {
  await start(page, { ...saved(3, 1), 'scores-2': { runs: [run(12, 7)], throws: [], streaks: [] } });
  await page.click('#play-defense');
  await page.click('#run');
  await lose(page);
  const runs = await page.evaluate(() => (window as any).game.scores.rows.runs as number[][]);
  expect(runs.map((r) => [r.length, r[5]])).toEqual([[6, 7], [6, 103]]);
  await page.evaluate(() => (window as any).game.scores.addNight(75, 9, 1));
  expect(await page.evaluate(() => (window as any).game.scores.rows.nights.map((n: number[]) => n.slice(1)))).toEqual([[75, 100_009]]);
  await page.reload();
  await loaded(page);
  expect(await shown(page)).toMatchObject({ labels: ['14 nm', '28 nm'], best: 1 });
  await page.click('#open-scores');
  await expect(page.locator('#scores')).toContainText('9');
  await expect(page.locator('#scores')).not.toContainText('100009');
});

for (const [wave, name] of [[25, '14 nm'], [12, undefined]] as const) {
  test(`the shared picture ${name ? 'names the node' : 'says nothing of nodes before wave 20'}`, async ({ page }) => {
    await page.addInitScript(() => {
      const texts: string[] = ((window as any).texts = []), fill = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (text, ...at) { texts.push(text); fill.call(this, text, ...at as [number, number]); };
    });
    await start(page, saved(3, name ? 1 : 0, wave));
    await page.click('#play-defense');
    await page.click('#run');
    await lose(page);
    await page.evaluate(() => { (window as any).texts.length = 0; });
    await page.click('#over-share');
    await expect(page.locator('#share-picture')).toBeVisible();
    const texts = await page.evaluate(() => (window as any).texts as string[]);
    expect(texts).toContain('Zombie attack');
    expect(texts.filter((t) => / nm$/.test(t))).toEqual(name ? [name] : []);
  });
}

test('the buttons that move and go back award them', async ({ page }) => {
  await start(page, { 'progress-3': { ram: 5, owned: owned(3), stock: {}, wave: SHRINK_FROM + 1 } });
  await page.click('#play-defense');
  await page.click('#shrink-open', { force: true }); // It pulses.
  await page.click('#move-yes');
  await expect.poll(() => nodeBadges(page)).toEqual(['n14']);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#shrink')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('#toasts')).toContainText('Die Shrink');
  const box = async (id: string) => (await page.locator(id).boundingBox())!;
  const below = await box('#tree header'), toast = await box('#toasts');
  expect(toast.y).toBeGreaterThanOrEqual(below.y + below.height); // The RAM can be read.
  await page.setViewportSize({ width: 667, height: 375 }); // There the toast covers the numbers.
  expect(await page.evaluate(() => {
    document.querySelector<HTMLElement>('#tree header')!.style.pointerEvents = 'auto'; // Or it would not be found.
    const { left, top } = document.getElementById('tree-ram')!.getBoundingClientRect();
    return !!document.elementFromPoint(left + 20, top + 15)?.closest('.toast');
  })).toBe(true);
  await page.keyboard.press('Escape');
  await page.click('#open-options');
  await page.click('#back');
  await page.click('#back-yes');
  expect(await nodeBadges(page)).toEqual(['n14', 'respin']);
});
