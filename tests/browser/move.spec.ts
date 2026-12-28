import type { Page } from '@playwright/test';
import { priceOf, reward, SHRINK_FROM, wavePlan, WEB } from '../../src/balance';
import { atSite, expect, loaded, open, pass, state, test } from './game';

/* Moving to the next technology node and back to the first, by the buttons. What is saved then: nodes.spec.ts. Between synced devices: sync.spec.ts. */

const START = { ram: 5000, owned: ['servo1', 'port1', 'port2', 'explosive1'], stock: { explosive: 1 } };
/** Opens the game for a player who has got to this wave on the first node, or on the one that these upgrades are of. */
async function start(page: Page, wave: number, saved: Record<string, unknown> = START) {
  await page.addInitScript(() => { localStorage['wafer-games.night-told'] = '1'; });
  await open(page, { ...saved, wave } as never);
}
const LATER = { ram: 5000, owned: ['n1-port1', 'n1-servo1'], stock: {}, peak: [2, 1, 0, 0, 0, 0, 0] };
const progress = (page: Page) => page.evaluate(() => {
  const { node, ram, bought, again } = (window as any).game.progress;
  return { node, ram, bought, again } as Record<string, unknown>;
});
const move = '#shrink-open', pulsing = { force: true }; // Playwright would wait for it to stand still.
/** Plays until this holds, with all zombies gone at once if `clear`. */
const until = (page: Page, phase: string, clear = false) => page.evaluate(async ({ phase, clear }) => {
  const g = (window as any).game;
  for (let i = 0; g.state.phase !== phase && i < 60_000; i++) {
    if (clear) g.zombies.clear();
    g.update(1 / 30);
    for (let k = 0; k < 8; k++) await null;
  }
}, { phase, clear });

test('nothing on the screen tells of nodes before wave 20 has been cleared', async ({ page }) => {
  await start(page, 20);
  await page.click('#play-defense');
  const shown = () => page.evaluate(() => document.body.innerText);
  await expect(page.locator('#run')).toBeVisible();
  for (const id of ['#tree-node', move]) await expect(page.locator(id)).toBeHidden();
  await page.locator('#world button:visible').first().click(); // The laser and the target lock have nm of their own.
  expect(await shown()).not.toMatch(/\d+ nm/i);
  await page.click('#pause');
  await page.click('#open-options');
  for (const id of ['#journey', '#reset-note']) await expect(page.locator(id)).toBeHidden();
  expect(await shown()).not.toMatch(/\d+ nm/i);
  await page.click('#options-close');

  await page.evaluate(() => (window as any).game.progress.reach(21));
  await page.click('#resume');
  await page.evaluate(() => (window as any).game.openTree());
  await expect(page.locator('#tree-node')).toHaveText(`28 nmClear wave ${SHRINK_FROM} to move to 14 nm`);
  await expect(page.locator(move)).toBeHidden();
  await expect(page.locator('.shrink-ready')).toHaveCount(0);
});

test('after wave 30 the player may move to 14 nm, after a question, and sees its upgrades', async ({ page }) => {
  await start(page, SHRINK_FROM + 1);
  await page.click('#play-defense');
  await expect(page.locator(move)).toHaveText('Move to 14 nm');
  await expect(page.locator(move)).toHaveClass(/shrink-ready/);
  await page.click(move, pulsing);
  await expect(page.locator('#move')).toContainText('score 2 times as much');
  await expect(page.locator('#move-synced')).toBeHidden();
  await expect(page.locator('#move-no')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#move')).toBeHidden();
  await expect(page.locator('#menu')).toBeHidden();
  await page.click(move, pulsing);
  await page.click('#move-no');
  expect(await progress(page)).toMatchObject({ node: 0, ram: 5000 });

  await page.click(move, pulsing);
  await page.click('#move-yes');
  await expect(page.locator('#shrink')).toBeVisible();
  await expect.poll(() => page.locator('#tree').getAttribute('data-node')).toBe('1'); // Already there, under the animation.
  await expect(page.locator('#shrink')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#shrink')).toHaveCount(0);
  await expect(page.locator('#menu')).toBeHidden();
  await expect(page.locator('#tree-ram')).toHaveText('0 GB');
  await expect(page.locator('#tree-node')).toHaveText('14 nm'); // The last one there is.
  await expect(page.locator(move)).toBeHidden();
  await expect(page.locator('#open-stock')).toBeHidden();
  expect(await progress(page)).toEqual({ node: 1, ram: 0, bought: ['port1'], again: true });
  await expect(page.locator('#buy')).toHaveText(`${priceOf(WEB.price, 1)} GB short`);
});

test('the move is saved before the animation, and with nothing earned yet the upgrades still come first', async ({ page }) => {
  await start(page, SHRINK_FROM + 1);
  await page.click('#play-defense');
  await page.click(move, pulsing);
  await page.click('#move-yes');
  await expect(page.locator('#shrink')).toBeVisible();
  await page.reload();
  await loaded(page);
  expect(await progress(page)).toEqual({ node: 1, ram: 0, bought: ['port1'], again: true });
  await page.click('#play-defense');
  await expect(page.locator('#tree')).toHaveAttribute('data-node', '1');
  await expect(page.locator('#run')).toBeVisible();
  await expect(page.locator('#shrink')).toHaveCount(0);
});

test('the result of the run that opens the next node offers the move, those after it do not', async ({ page }) => {
  await start(page, SHRINK_FROM);
  await page.click('#play-defense');
  const fall = async () => {
    await page.click('#run');
    await page.evaluate((wave) => { const g = (window as any).game; g.wave = wave; g.startWave(); }, SHRINK_FROM);
    await until(page, 'cleared', true);
    await until(page, 'over');
    await pass(page, 'game', 2.5);
    await expect(page.locator('#over')).toBeVisible();
  };
  await fall();
  await expect(page.locator('#over-shrink')).toHaveText('Move to 14 nm');
  await page.click('#again');
  await expect(page.locator(move)).toBeVisible();
  await fall();
  await expect(page.locator('#over-shrink')).toBeHidden();
});

test('a run on 14 nm has more and faster zombies, some in hard hats, double scores, and tells the statistics', async ({ page }) => {
  await atSite(page);
  const events: Record<string, any>[] = [];
  await page.route('**/api/diagnostics', (route) => {
    events.push(JSON.parse(route.request().postData()!));
    return route.fulfill({ status: 204 });
  });
  await start(page, 12, LATER); // Past the first waves, which are easier.
  await page.click('#play-defense');
  await page.click('#run');
  const seen = await page.evaluate(async (wave) => {
    const g = (window as any).game;
    g.wave = wave;
    g.startWave();
    const { horde } = g.state, met = new Set<any>();
    for (let i = 0; g.state.phase === 'wave' && i < 60_000 && met.size < horde; i++) {
      g.update(1 / 30);
      for (const z of g.zombies.walking) {
        met.add(z);
        z.position.z = -90; // Held there, or the first would reach the robot before the last has come.
      }
      for (let k = 0; k < 8; k++) await null;
    }
    const all = [...met], hats = all.filter((z) => z.hatted).length;
    const z = g.zombies.walking.find((z: any) => z.kind === 'walker'), before = g.state.score, { distance } = z;
    g.weapons.hit(z, 9, 'laser');
    return { horde, hats, speeds: [...new Set(all.map((z) => z.speed))], points: { distance, score: g.state.score - before } };
  }, 9);
  const plan = wavePlan(9, false, 1);
  expect(plan.count).toBeGreaterThan(wavePlan(9).count);
  expect(seen).toMatchObject({ horde: plan.count, speeds: [plan.speed], points: { score: Math.round(reward(seen.points.distance)) * 2 } });
  expect(seen.hats).toBeGreaterThan(0);
  expect(seen.hats).toBeLessThan(plan.count / 2);

  await until(page, 'over');
  expect(await state(page)).toMatchObject({ phase: 'over', node: 1 });
  const told = (name: string) => events.find((e) => e.name === name)?.data;
  await expect.poll(() => told('run')).toMatchObject({ wave: 9, node: 1, again: 1 });

  // The Night Shift is harder there too.
  await page.evaluate(() => (window as any).game.startNight());
  await page.evaluate(() => { const g = (window as any).game; g.startWave(); });
  await until(page, 'over');
  await expect.poll(() => told('night')).toMatchObject({ node: 1 });
});

test('a run belongs to the node on which it began, on the World board and in the statistics, though the player has moved meanwhile', async ({ page }) => {
  await atSite(page);
  const events: Record<string, any>[] = [], signed: Record<string, any>[] = [];
  await page.route('**/api/diagnostics', (route) => {
    events.push(JSON.parse(route.request().postData()!));
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/ticket', (route) => route.fulfill({ json: { ticket: `${Date.now()}.x` } }));
  await page.route('**/api/receipt', (route) => {
    signed.push(JSON.parse(route.request().postData()!));
    return route.fulfill({ json: {} });
  });
  await start(page, SHRINK_FROM + 1);
  await page.click('#play-defense');
  await page.click('#run');
  await page.evaluate(() => { const g = (window as any).game; g.startWave(); g.score = 50; g.progress.shrink(); });
  await until(page, 'over');
  await expect.poll(() => events.find((e) => e.name === 'run')?.data).toMatchObject({ node: 0, again: 0 });
  await expect.poll(() => signed.find((s) => s.mode === 'defense')).toMatchObject({ node: 0 });
});

test('from the options a player goes back to 28 nm, after a question, but not in a run or with a cheat', async ({ page }) => {
  await start(page, 12, LATER);
  await page.evaluate(() => { localStorage['wafer-games.best-score-2'] = '900'; });
  await page.click('#open-options');
  await expect(page.locator('#back')).toHaveText('Back to 28 nm');
  await expect(page.locator('#reset-note')).toBeVisible();
  await page.click('#back');
  await expect(page.locator('#back-text')).toContainText('Start the journey again from 28 nm?');
  await expect(page.locator('#back-synced')).toBeHidden();
  await expect(page.locator('#back-no')).toBeFocused();
  await page.click('#back-no');
  await expect(page.locator('#back')).toBeVisible();
  expect(await progress(page)).toMatchObject({ node: 1, ram: 5000 });
  await page.click('#options-close');

  // In the middle of a run it is not there.
  await page.click('#play-defense');
  await page.click('#run');
  await page.click('#pause');
  await page.click('#open-options');
  await expect(page.locator('#journey')).toBeHidden();
  await page.fill('#code', 'test immortal');
  await page.press('#code', 'Enter');
  await expect(page.locator('#cheat')).toBeVisible(); // This has ended the run.
  await expect(page.locator('#journey')).toBeHidden();
  await page.click('#cheat-off');
  await expect(page.locator('#back')).toBeVisible();

  await page.click('#back');
  await page.click('#back-yes');
  await expect(page.locator('#back-status')).toHaveText('You are back on 28 nm.');
  await expect(page.locator('#back')).toBeHidden(); // Nothing to leave yet.
  expect(await progress(page)).toEqual({ node: 0, ram: 0, bought: [], again: true });
  await page.click('#options-close');
  await expect(page.locator('#menu-score')).toHaveText('Best 900');
  await page.click('#play-defense');
  await expect(page.locator('#tree')).toHaveAttribute('data-node', '0');
  await expect(page.locator('#tree-node')).toContainText('28 nm');
  await expect(page.locator('#run')).toBeVisible();
});

test('the buttons and questions of the nodes fit on every screen', async ({ page }) => {
  await start(page, SHRINK_FROM + 1);
  await page.evaluate(() => { localStorage['wafer-games.achievements-2'] = JSON.stringify({ done: ['owner'], bonks: 10 }); });
  await page.reload();
  await loaded(page);
  await page.click('#play-defense');
  for (const [width, height] of [[1280, 720], [390, 844], [360, 640], [844, 390], [667, 375]]) {
    const at = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    for (const id of ['#tree-node', '#run', '#night-run', '#open-stock', move, '#buy']) {
      if (id !== '#open-stock' || await page.locator(id).isVisible()) await expect(page.locator(id), `${id} at ${at}`).toBeInViewport({ ratio: 0.97 });
    }
    const cut = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#go button')].filter((b) => b.offsetParent && b.scrollWidth > b.clientWidth + 1).map((b) => b.id));
    expect(cut, at).toEqual([]);
    await page.click(move, pulsing);
    for (const id of ['#move-no', '#move-yes']) await expect(page.locator(id), `${id} at ${at}`).toBeInViewport({ ratio: 0.95 });
    expect(await page.evaluate(() => { const d = document.getElementById('move')!; return d.scrollWidth - d.clientWidth; }), at).toBe(0);
    await page.click('#move-no');
  }
});
