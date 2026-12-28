import type { Page } from '@playwright/test';
import { priceOf, SHRINK_FROM, WEB, type WebNode } from '../../src/balance';
import { atSite, expect, loaded, pass, state, test } from './game';

/* What a player has on each technology node, and what goes along when leaving one. Nothing on the screen does that yet, so the tests call it. Between synced devices: sync.spec.ts. */

const all = (n: WebNode): WebNode[] => [n, ...n.next.flatMap(all)], UPGRADES = all(WEB), ids = UPGRADES.map((n) => n.id);
const priced = (id: string) => priceOf(UPGRADES.find((n) => n.id === id)!.price, 1);
const run = (wave: number, at = 5) => ({ at, score: 900, wave, kills: 40, ram: 30, upgrades: 2 });

/** Opens the game with this saved, by the names without `wafer-games.`. A reload keeps what the game has saved, or erased. */
async function start(page: Page, items: Record<string, unknown> = {}) {
  await page.addInitScript((items) => {
    if (sessionStorage.given) return;
    sessionStorage.given = 'yes';
    for (const [key, value] of Object.entries(items)) localStorage[`wafer-games.${key}`] = JSON.stringify(value);
  }, items);
  await page.goto('/');
  await loaded(page);
}
const read = (page: Page, key: string) => page.evaluate((key) => JSON.parse(localStorage[`wafer-games.${key}`] ?? 'null'), key);
const now = (page: Page) => page.evaluate(async () => {
  const { progress, nodesKnown } = await import('/src/progress.ts' as string);
  const { node, again, wave, ram, shrinkable } = progress;
  return { node, again, wave, ram, shrinkable, known: nodesKnown(), bought: progress.bought, stock: progress.stocked } as Record<string, any>;
});
const shrink = (page: Page) => page.evaluate(() => (window as any).game.progress.shrink() as boolean);
const restart = (page: Page) => page.evaluate(() => (window as any).game.progress.restart());
async function reload(page: Page) {
  await page.reload();
  await loaded(page);
}
/** With so many ports, one arm or two, in the modes that are the same on every node. */
async function robotIs(page: Page, mode: 'olympics' | 'practice', ports: number, dual: boolean) {
  await page.click(`#play-${mode}`);
  await pass(page, mode, 0.5);
  expect(await page.evaluate((mode) => { const g = (window as any)[mode]; return { ports: g.stations.length, dual: g.robot.dual }; }, mode), mode).toEqual({ ports, dual });
  await page.click('#pause');
}
async function erase(page: Page, what: 'reset' | 'erase') {
  await page.click('#open-options');
  await page.click(`#${what}`);
  await Promise.all([page.waitForEvent('load'), page.click(`#${what}-yes`)]);
  await loaded(page);
}

test('what was saved before there were nodes loads as it was, and stays as a backup', async ({ page }) => {
  const old = { ram: 77, owned: ['laser1', 'port1', 'servo1'], stock: { laser: 2 } };
  await start(page, { 'progress-2': old, 'achievements-2': { done: ['first'], bonks: 40 }, 'scores-2': { runs: [run(6)], throws: [], streaks: [] } });
  expect(await now(page)).toEqual({ node: 0, again: false, wave: 6, ram: 77, shrinkable: false, known: false, bought: expect.arrayContaining(old.owned), stock: old.stock });
  expect(await read(page, 'progress-3')).toEqual({ ...old, owned: expect.arrayContaining(old.owned), wave: 6 });
  await page.evaluate(() => (window as any).game.progress.earn(3));
  expect(await read(page, 'progress-2')).toEqual(old);
  // A tab that still has the old version goes on with that one, and nothing of it gets here.
  await page.evaluate(() => { localStorage['wafer-games.progress-2'] = JSON.stringify({ ram: 9999, owned: ['servo1'], stock: {} }); });
  await reload(page);
  expect(await now(page)).toMatchObject({ ram: 80, bought: expect.arrayContaining(old.owned) });
});

test('the next node is open after wave 30, and begins with nothing but the second load port', async ({ page }) => {
  const owned = ['servo1', 'port1', 'port2', 'hoist1', 'arm1', 'laser1'];
  await start(page, { 'progress-3': { ram: 5000, owned, stock: { laser: 3 } }, 'scores-2': { runs: [run(SHRINK_FROM)], throws: [{ at: 1, value: 20 }], streaks: [] }, 'achievements-2': { done: ['owner', 'first'], bonks: 40 } });
  expect(await now(page)).toMatchObject({ shrinkable: false, known: true, again: false, wave: SHRINK_FROM }); // It ended there, so it was not cleared.
  expect(await shrink(page)).toBe(false);
  await page.evaluate((run) => (window as any).game.scores.addRun(run), { score: 950, wave: SHRINK_FROM + 1, kills: 1, ram: 1, upgrades: 1 });
  expect((await now(page)).shrinkable).toBe(true);
  expect(await shrink(page)).toBe(true);
  const fresh = { node: 1, again: true, wave: 0, ram: 0, shrinkable: false, known: true, bought: ['port1'], stock: {} };
  expect(await now(page)).toEqual(fresh);
  expect(await shrink(page)).toBe(false);
  await reload(page); // The deepest run, from the node before, does not count here.
  expect(await now(page)).toEqual(fresh);
  expect(await read(page, 'progress-3')).toMatchObject({ owned: ['n1-port1'], peak: [2, 1, 0, 1, 0, 1, 0] });
  expect((await read(page, 'achievements-2'))).toMatchObject({ done: expect.arrayContaining(['owner', 'first']), bonks: 40 });
  expect((await read(page, 'scores-2')).runs).toHaveLength(2);

  // Against zombies the robot has begun again; elsewhere it is as good as ever.
  await robotIs(page, 'olympics', 3, true);
  await robotIs(page, 'practice', 3, true);
  await page.click('#play-defense');
  expect(await page.evaluate(() => { const g = (window as any).game; return { ports: g.stations.length, dual: g.robot.dual }; })).toEqual({ ports: 2, dual: false });

  // Upgrades come in their order, at the prices of the node, and the statistics get their plain names.
  const bought = await page.evaluate(async () => {
    const { nodes, progress } = await import('/src/progress.ts' as string), n = (id: string) => nodes.find((n: any) => n.id === id);
    const seen = () => nodes.filter((n: any) => progress.visible(n)).map((n: any) => n.id).sort();
    progress.earn(1000);
    const before = seen(), early = progress.buy(n('servo2')), done = progress.buy(n('servo1'));
    return { before, early, done, after: seen(), ram: progress.ram, lifetime: progress.lifetime, bought: progress.bought };
  });
  expect(bought).toMatchObject({ before: ['port1', 'servo1'], early: false, done: true, ram: 1000 - priced('servo1'), lifetime: 1000 });
  expect(bought.after.length).toBeGreaterThan(3);
  expect([...bought.bought].sort()).toEqual(['port1', 'servo1']);
  expect((await read(page, 'progress-3')).owned.sort()).toEqual(['n1-port1', 'n1-servo1']);
});

test('starting again on the first node keeps the records and the best robot, and can be done again and again', async ({ page }) => {
  await start(page, { 'progress-3': { ram: 50, owned: ['servo1', 'port1', 'port2', 'arm1'], stock: {}, wave: 31 }, 'best-score-2': 900 });
  const best = () => page.evaluate(() => ['port', 'arm', 'servo'].map((t) => (window as any).game.progress.best(t)) as number[]);
  for (let i = 0; i < 2; i++) {
    expect(await shrink(page)).toBe(true);
    await restart(page);
    expect(await now(page)).toEqual({ node: 0, again: true, wave: 0, ram: 0, shrinkable: false, known: true, bought: [], stock: {} });
    expect(await best()).toEqual([2, 1, 1]);
    await page.evaluate(() => (window as any).game.progress.reach(31));
  }
  await reload(page);
  await expect(page.locator('#menu-score')).toHaveText('Best 900');
  await robotIs(page, 'olympics', 3, true);
  // Only Reset progress ends that.
  await erase(page, 'reset');
  expect(await now(page)).toEqual({ node: 0, again: false, wave: 0, ram: 0, shrinkable: false, known: false, bought: [], stock: {} });
  expect(await best()).toEqual([0, 0, 0]);
  await robotIs(page, 'olympics', 1, false);
});

test('whoever has heard of no nodes cannot start again, and with a cheat nobody can leave a node', async ({ page }) => {
  await start(page, { 'progress-3': { ram: 50, owned: ['servo1'], stock: {}, wave: 20 } });
  await restart(page);
  expect(await now(page)).toMatchObject({ known: false, again: false, ram: 50 });
  await page.evaluate(() => { const { progress } = (window as any).game; progress.reach(40); progress.cheat('immortal'); progress.reach(60); });
  expect(await now(page)).toMatchObject({ known: true, shrinkable: false, wave: 40 });
  expect(await shrink(page)).toBe(false);
  await restart(page);
  expect(await now(page)).toMatchObject({ again: false, ram: 50, wave: 40 });
});

test('a run that still goes on in another tab when the node is left brings nothing to the next one', async ({ page, tab }) => {
  await start(page, { 'progress-3': { ram: 50, owned: ['servo1'], stock: {}, wave: 31 } });
  await start(tab);
  await tab.click('#play-defense');
  await tab.click('#run');
  await expect.poll(async () => (await state(tab)).phase).toBe('ready');
  const play = () => tab.evaluate(() => { const { progress } = (window as any).game; progress.earn(500); progress.reach(35); });
  expect(await shrink(page)).toBe(true);
  await play();
  expect(await now(page)).toMatchObject({ node: 1, ram: 0, wave: 0 });
  await tab.evaluate(() => (window as any).game.openTree());
  await tab.evaluate(() => (window as any).game.progress.renew());
  await tab.evaluate(() => (window as any).game.progress.earn(7));
  expect(await now(page)).toMatchObject({ node: 1, ram: 7 });
});

test('a wave from 20 on counts as soon as it is cleared, and the first ones are easier again on another node', async ({ page }) => {
  await start(page, { 'progress-3': { ram: 5, owned: ids, stock: {} }, 'night-told': 1, 'scores-2': { runs: [run(12)], throws: [], streaks: [] } });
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
  }, 21);
  const gentle = () => page.evaluate(() => (window as any).game.state.gentle as boolean);
  expect((await state(page)).phase).toBe('cleared');
  expect(await gentle()).toBe(false);
  expect(await now(page)).toMatchObject({ wave: 22, known: true });
  await page.evaluate(() => { const { progress, openTree } = (window as any).game; openTree(); progress.reach(31); progress.shrink(); });
  await page.click('#run');
  expect(await gentle()).toBe(true);
});

test('the Night Shift stays open when the player starts over, and is closed by Delete all my data', async ({ page }) => {
  await atSite(page);
  await page.route('**/api/board', (route) => route.fulfill({ status: 204 }));
  await start(page, { 'progress-3': { ram: 5, owned: ['servo1'], stock: {} }, 'achievements-2': { done: ['owner'], bonks: 10 } });
  /** The upgrades, from which a night starts, show only to those who have earned RAM. */
  const night = async () => {
    await page.evaluate(() => (window as any).game.progress.earn(1));
    await page.click('#play-defense');
    await page.evaluate(() => (window as any).game.openTree());
    await expect(page.locator('#run')).toBeVisible();
    const open = await page.locator('#night-run').isVisible();
    await reload(page);
    return open;
  };
  await page.evaluate(() => { localStorage['wafer-games.night-told'] = '1'; });
  expect(await night()).toBe(true);
  await erase(page, 'reset');
  expect(await read(page, 'achievements-2')).toBeNull();
  expect(await night()).toBe(true);
  await erase(page, 'erase');
  expect(await night()).toBe(false);
});
