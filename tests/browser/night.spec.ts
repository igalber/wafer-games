import type { Page } from '@playwright/test';
import { onRequestGet, onRequestPost } from '../../functions/api/board';
import { onRequestPost as askTicket } from '../../functions/api/ticket';
import { makeTicket, SITE } from '../../functions/shared';
import { NIGHT, nightPlan, WEB, type WebNode } from '../../src/balance';
import { AT } from '../../src/badges';
import { boardId } from '../../src/world';
import { database } from '../unit/d1';
import { atSite, expect, loaded, open, pass, play, test } from './game';

/* The Night Shift: the endless run of Zombie attack. */

const all = (n: WebNode): string[] => [n.id, ...n.next.flatMap(all)];
const night = (page: Page) => page.evaluate(() => {
  const { state, best } = (window as any).game;
  return { ...state, best, saved: localStorage['wafer-games.nights'] ?? null, runs: (window as any).game.scores.rows.runs.length, score2: localStorage['wafer-games.best-score-2'] ?? null };
});
/** Opens the upgrades of a player who has beaten the first boss and has heard of the nights, and starts a night. */
async function begin(page: Page, owned: string[] = ['servo1'], press = '#night-run') {
  await page.addInitScript(() => { localStorage['wafer-games.achievements-2'] ??= JSON.stringify({ done: ['owner'], bonks: 0 }); localStorage['wafer-games.night-told'] ??= '1'; });
  await open(page, { ram: 5, owned });
  await page.click('#play-defense');
  await page.click(press);
}
/** Goes on from this second, once the first wafer has been picked. */
async function skipTo(page: Page, seconds: number) {
  await page.evaluate(async (seconds) => {
    const g = (window as any).game;
    for (let i = 0; g.state.phase === 'ready' && i < 3000; i++) { if (i % 6 === 0) g.autoStep(); g.update(1 / 30); for (let k = 0; k < 8; k++) await null; }
    g.lasted = seconds;
  }, seconds);
}

test('a night can be played from the start to the end and once more, and has records of its own', async ({ page }) => {
  await begin(page);
  await expect(page.locator('#tree')).toBeHidden();
  await expect(page.locator('#hud-defense .stats div').first()).toHaveText('Time0:00');
  await expect(page.locator('#hud-defense .stats div').nth(1)).toHaveText('Bonked0');
  expect(await night(page)).toMatchObject({ phase: 'ready', night: true, lasted: 0 });
  await pass(page, 'game', 20); // Nobody comes before the first wafer.
  expect(await night(page)).toMatchObject({ phase: 'ready', lasted: 0, walking: 0 });

  await play(page, 'game', '#over', 1500);
  await expect(page.locator('#over')).toBeVisible();
  const end = await night(page), seconds = Math.floor(end.lasted);
  expect(end.phase).toBe('over');
  expect(end.kills).toBeGreaterThan(0);
  expect(end.earned).toBeGreaterThan(0);
  await expect(page.locator('#over-text')).toHaveText(`New best time: you held out for ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} and dropped ${end.kills} ${end.kills === 1 ? 'zombie' : 'zombies'}.`);
  // Nothing in the records of the waves.
  expect(JSON.parse(end.saved).nights).toEqual([[expect.any(Number), seconds, end.kills]]);
  expect([end.runs, end.score2]).toEqual([0, null]);

  await page.click('#again');
  await expect(page.locator('#tree')).toBeVisible();
  expect(await page.evaluate(() => (window as any).game.progress.ram)).toBe(5 + end.earned);
  await page.click('#night-run');
  expect(await night(page)).toMatchObject({ phase: 'ready', night: true, lasted: 0, kills: 0, earned: 0 });
  await skipTo(page, 1);
  expect((await night(page)).phase).toBe('wave');
  // A run through the waves is as it was before.
  await page.evaluate(() => (window as any).game.openTree());
  await page.click('#run');
  await expect(page.locator('#hud-defense .stats div').first()).toHaveText('Wave1');
  await expect(page.locator('#hud-defense .stats div').nth(1)).toHaveText('Score0');
  expect(await night(page)).toMatchObject({ phase: 'ready', night: false, wave: 1 });
});

test('carriers cross the corridor, and a wafer can be sent up to one', async ({ page }) => {
  await begin(page);
  await skipTo(page, 1);
  expect(await page.evaluate(() => (window as any).game.oht.on)).toBe(true);
  const sent = await page.evaluate(async () => {
    const g = (window as any).game;
    g.oht.turns = 0;
    for (let i = 0; i < 3000 && !(g.robot.loaded >= 0 && g.oht.targets.length); i++) {
      g.zombies.clear();
      if (i % 6 === 0 && g.robot.loaded < 0) g.autoStep();
      g.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
    const car = g.oht.targets[0];
    car.speed = 0.001;
    car.x = 0;
    void g.toss(0.7, 0.5, 0, 0, 90, car);
    for (let i = 0; i < 600 && !g.oht.down; i++) {
      g.zombies.clear();
      g.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
    return g.oht.down;
  });
  expect(sent).toBeGreaterThan(0);
});

test('it opens with the first boss that is beaten, also one from before there were nights', async ({ page }) => {
  await open(page, { ram: 5, owned: ['servo1'] });
  await page.click('#play-defense');
  await expect(page.locator('#run')).toBeVisible();
  await expect(page.locator('#night-run')).toBeHidden();
  await expect(page.locator('#night-news')).toBeHidden();
  await page.click('#run');
  await page.evaluate(async () => {
    const g = (window as any).game;
    g.wave = 10;
    g.startWave();
    g.boss.hp = 1;
    for (let i = 0; g.boss && i < 9000; i++) {
      for (const z of [...g.zombies.walking]) z.position.z = Math.min(z.position.z, -40);
      if (i % 6 === 0) g.autoStep();
      g.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
    g.openTree();
  });
  await expect(page.locator('#night-run')).toBeVisible();
  // Said once, at this first visit since.
  await expect(page.locator('#night-news')).toBeVisible();
  await page.click('#night-news-close');
  await expect(page.locator('#night-news')).toBeHidden();
  // The dialog is gone a moment before it is saved that it was read.
  await expect.poll(() => page.evaluate(() => localStorage['wafer-games.night-told'])).toBe('1');
  await page.reload();
  await loaded(page);
  await page.click('#play-defense');
  await expect(page.locator('#night-run')).toBeVisible();
  await expect(page.locator('#night-news')).toBeHidden();

  // Whoever has a run past wave 10 in the list has beaten that boss.
  await page.evaluate(() => {
    localStorage.removeItem('wafer-games.achievements-2');
    localStorage.removeItem('wafer-games.night-told');
    localStorage['wafer-games.scores-2'] = JSON.stringify({ runs: [{ at: 1, score: 1, wave: 11, kills: 1, ram: 1, upgrades: 1 }], throws: [], streaks: [] });
  });
  await page.reload();
  await loaded(page);
  await expect(page.locator('#night-news')).toBeHidden(); // Not over the menu.
  await page.click('#play-defense');
  await expect(page.locator('#night-run')).toBeVisible();
  // Also news to whoever beat that boss before there were nights.
  await expect(page.locator('#night-news')).toBeVisible();
});

test('the crowd comes in surges with lulls, bosses come by the clock, and it only gets harder', async ({ page }) => {
  await begin(page);
  await skipTo(page, 25);
  await pass(page, 'game', 1);
  await expect(page.locator('#bonk-text')).toHaveText('Surge 1');
  await skipTo(page, NIGHT.turn - 5);
  await pass(page, 'game', 0.2);
  await expect(page.locator('#bonk-text')).toHaveText('Lull: load up');
  await expect(page.locator('#bonks')).toHaveClass(/done/);
  // Nobody arrives, so time can pass.
  const seen = await page.evaluate(async () => {
    const g = (window as any).game, bosses: [number, string][] = [];
    let had = null, most = 0;
    g.lasted = 40;
    for (let t = 0; t < 420; t += 1 / 15) {
      for (const z of g.zombies.walking) z.position.z = Math.min(z.position.z, -60);
      if (g.boss && g.boss !== had) bosses.push([Math.round(t), document.querySelector('#boss-name')!.textContent!]);
      had = g.boss;
      if (g.boss && t % 20 < 0.1) for (const z of [...g.zombies.walking]) if (z === g.boss) g.boss.hp = Math.max(1, g.boss.hp - 1);
      most = Math.max(most, g.zombies.walking.length);
      g.update(1 / 15);
      for (let k = 0; k < 4; k++) await null;
    }
    return { bosses, most, phase: g.state.phase };
  });
  expect(seen.phase).toBe('wave');
  expect(seen.most).toBeLessThanOrEqual(70); // The limit on those drawn holds.
  // The next one waits while the first still stands.
  expect(seen.bosses).toHaveLength(1);
  expect(seen.bosses[0][1]).toBe('Tool Owner');
  for (let t = 0; t < 1200; t += NIGHT.turn) {
    const now = nightPlan(t), later = nightPlan(t + NIGHT.turn);
    expect(later.interval).toBeLessThan(now.interval);
    expect(later.ram).toBeGreaterThan(now.ram);
  }
});

test('weapons and safety devices are ready again after some time instead of some waves', async ({ page }) => {
  await begin(page, all(WEB), '#night-run');
  await skipTo(page, 30);
  const got = await page.evaluate(async (turn) => {
    const g = (window as any).game, { litho, killall } = g.weapons;
    const wait = async (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 15) { for (const z of g.zombies.walking) z.position.z = Math.min(z.position.z, -60); g.update(1 / 15); for (let k = 0; k < 4; k++) await null; } };
    await wait(5);
    const armed = () => g.guards.all.map((x: any) => x.armed);
    const start = armed();
    g.fire('litho');
    g.fire('killall');
    const fired = litho.ready, need = litho.reload;
    // One walks into the light curtain.
    await wait(1);
    while (!g.zombies.walking.length) await wait(1);
    const z = g.zombies.walking.find((o: any) => o !== g.boss);
    z.position.z = -8;
    for (let i = 0; i < 200 && armed().every(Boolean); i++) { g.update(1 / 30); for (let k = 0; k < 4; k++) await null; }
    const struck = armed();
    await wait(turn + 1);
    const again = armed();
    await wait(Math.max(0, need - turn));
    return { start, fired, need, struck, again, litho: litho.ready, killall: killall.ready };
  }, NIGHT.turn);
  expect(got.start).toEqual([true, true, true]);
  expect(got.fired).toBe(false);
  expect(got.need % NIGHT.turn).toBe(0);
  expect(got.struck).toContain(false);
  expect(got.again).toEqual([true, true, true]);
  expect(got.litho).toBe(true);
  expect(got.killall, 'still once per run').toBe(false);
});

test('holding out is an achievement, those of the waves are not given at night, and with a cheat nothing is saved', async ({ page }) => {
  await begin(page);
  await skipTo(page, AT.night - 1);
  const done = () => page.evaluate(() => JSON.parse(localStorage['wafer-games.achievements-2']).done as string[]);
  expect(await done()).not.toContain('overtime');
  await pass(page, 'game', 1.2);
  expect(await done()).toContain('overtime');
  expect(await done()).not.toContain('graveyard');
  await play(page, 'game', '#over', 600);
  expect(await done()).not.toContain('scrapped');

  await page.evaluate(() => localStorage.removeItem('wafer-games.nights'));
  await page.reload();
  await loaded(page);
  await page.click('#open-options');
  await page.fill('#code', 'test upgrades');
  await page.press('#code', 'Enter');
  await page.click('#options-close');
  await page.click('#play-defense');
  await page.click('#night-run');
  await skipTo(page, 1100);
  await pass(page, 'game', 120);
  await expect(page.locator('#over')).toBeVisible();
  await expect(page.locator('#over-ram')).toHaveText('Cheating, so nothing was saved');
  expect((await night(page)).saved).toBeNull();
  expect(await done()).not.toContain('graveyard');
});

test('a night that is left through the menu is not kept, and one that ends is in the high scores', async ({ page }) => {
  await begin(page);
  await skipTo(page, 65);
  await page.click('#pause');
  await expect(page.locator('#menu')).toBeVisible();
  await page.click('#play-olympics');
  await page.keyboard.press('Escape');
  await page.click('#open-scores');
  await expect(page.locator('#scores-best')).toContainText('Night Shift');
  expect((await night(page)).saved).toBeNull();
  await page.evaluate(() => { localStorage['wafer-games.nights'] = JSON.stringify({ nights: [[1.79e12, 125, 41], [1.78e12, 754, 916]] }); });
  await page.click('#scores-close');
  await page.click('#open-scores');
  const table = page.locator('#scores-best table').filter({ hasText: 'Bonked' });
  await expect(table.locator('tbody tr')).toHaveText([/^112:34916/, /^22:0541/]);
});

test('its result goes to a list of its own on the World board', async ({ page }) => {
  const db = database(), KEY = 'signs tickets', key = 'k'.repeat(22), modes: string[] = [];
  await atSite(page);
  await page.route('**/api/ticket', async (route) => {
    const body = route.request().postData()!, { mode } = JSON.parse(body);
    modes.push(mode);
    expect((await askTicket({ env: { TICKET_KEY: KEY }, request: new Request(`${SITE}/api/ticket`, { method: 'POST', headers: { Origin: SITE }, body }) })).status).toBe(200);
    await route.fulfill({ json: { ticket: await makeTicket(KEY, mode, await boardId(key), Date.now() - 3_600_000) } }); // The test plays faster than real time.
  });
  await page.route('**/api/board*', async (route) => {
    const post = route.request().method() === 'POST', { search } = new URL(route.request().url());
    const answer = await (post ? onRequestPost : onRequestGet)({ env: { DB: db.DB, TICKET_KEY: KEY }, request: new Request(`${SITE}/api/board${search}`, { method: route.request().method(), headers: { Origin: SITE }, body: post ? route.request().postData()! : undefined }) });
    await route.fulfill({ status: answer.status, body: await answer.text() });
  });
  await page.addInitScript((key) => { localStorage['wafer-games.options'] ??= JSON.stringify({ name: 'Dana', board: key, times: { name: 5, board: 5 } }); }, key);
  await begin(page);
  await play(page, 'game', '#over', 900);
  await expect(page.locator('#over')).toBeVisible();
  const { lasted, kills } = await night(page);
  await expect.poll(() => db.sqlite.prepare("SELECT value, wave FROM board WHERE mode = 'night' AND week = 0").all().map((r) => ({ ...r }))).toEqual([{ value: Math.floor(lasted), wave: kills }]);
  expect(modes).toEqual(['night']);
  await expect(page.locator('#over-board')).not.toContainText('not on the World board');
  await page.click('#again');
  await page.keyboard.press('Escape');
  await page.click('#open-scores');
  await page.click('#tab-world');
  const list = page.locator('#world-lists table').filter({ hasText: 'Bonked' });
  await expect(list.locator('tbody tr')).toHaveCount(1);
  await expect(list).toContainText('Dana');
  await expect(list).toContainText(String(kills));
  db.sqlite.close();
});

test.describe('on a phone', () => {
  for (const [name, viewport] of Object.entries({ upright: { width: 390, height: 844 }, small: { width: 320, height: 568 }, 'on its side': { width: 844, height: 390 } })) {
    test.describe(name, () => {
      test.use({ viewport, hasTouch: true });
      test('the buttons before a run do not cover each other, and a night starts with a tap', async ({ page }) => {
        await page.addInitScript(() => { localStorage['wafer-games.achievements-2'] ??= JSON.stringify({ done: ['owner'], bonks: 0 }); localStorage['wafer-games.night-told'] ??= '1'; });
        await open(page, { ram: 500, owned: ['port1', 'servo1', 'toss1', 'explosive1', 'laser1'] });
        await page.click('#play-defense');
        const boxes = [];
        for (const id of ['#open-stock', '#night-run', '#run', '#buy']) {
          await expect(page.locator(id)).toBeVisible();
          boxes.push((await page.locator(id).boundingBox())!);
        }
        for (const [i, a] of boxes.entries()) {
          expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= viewport.width && a.y + a.height <= viewport.height, `${i} is on the screen`).toBe(true);
          expect(Math.min(a.width, a.height)).toBeGreaterThanOrEqual(40);
          for (const b of boxes.slice(i + 1)) expect(a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1, `${i} is free`).toBe(true);
        }
        await page.tap('#night-run');
        expect(await night(page)).toMatchObject({ phase: 'ready', night: true });
        // The longest time still fits next to the other numbers.
        await page.evaluate(() => { (window as any).game.lasted = 3599; });
        const [time, bonked] = await page.locator('#hud-defense .stats div').evaluateAll((all) => all.map((d) => d.querySelector('b')!.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right })));
        expect(time.left).toBeGreaterThanOrEqual(0);
        expect(time.right).toBeLessThanOrEqual(bonked.left);
      });
    });
  }
});
