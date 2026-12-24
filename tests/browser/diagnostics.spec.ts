import type { Page } from '@playwright/test';
import { expect, open, pass, play, test } from './game';

type Event = { player: string; name: string; mode?: string; data: Record<string, any>; state: { badges: string[]; upgrades: string[]; score: number } };

/** Collects what is sent. `real` makes the page believe that this server is the public address. */
async function listen(page: Page, real = true) {
  const sent: Event[] = [];
  await page.route('**/api/diagnostics', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  // Before the game's scripts, which are deferred.
  if (real) await page.addInitScript(() => document.addEventListener('readystatechange', () => {
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', `${location.origin}/`);
  }, { once: true }));
  return sent;
}

/**
 * Waits until enough time played has been counted to be reported, which takes a second. The game counts by its frames and leaves out those
 * that come more than a second after the one before, as the first one does after a script that played fast. So a fixed wait may be too short.
 */
const played = (page: Page) => page.evaluate(() => new Promise<void>((done) => {
  let last = 0, sum = 0;
  const frame = (now: number) => {
    if (last && now - last <= 1000) sum += now - last;
    last = now;
    if (sum >= 1200) done();
    else requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}));

test('a visit, the mode, a finished run and the time played are reported', async ({ page }) => {
  const sent = await listen(page);
  const find = (name: string, mode?: string) => sent.find((e) => e.name === name && (!mode || e.mode === mode));
  await open(page);
  await expect.poll(() => find('visit')?.data.load).toBeGreaterThan(0);
  await page.click('#play-defense');
  await expect.poll(() => find('play', 'defense')).toBeTruthy();
  await play(page, 'game', '#over', 900);
  await expect.poll(() => find('run')).toBeTruthy();
  const run = find('run')!;
  const end = await page.evaluate(() => (window as any).game.state);
  expect(run.data).toMatchObject({ wave: end.wave, score: end.score, kills: end.kills, upgrades: 0 });
  expect(run.data.seconds).toBeGreaterThan(5);
  expect(run.state).toMatchObject({ score: end.score, upgrades: [] });
  expect(run.state.badges).toContain('first');

  await played(page);
  await page.click('#pause');
  await page.click('#play-practice');
  await expect.poll(() => find('time', 'defense')?.data.seconds).toBeGreaterThan(0);
  await expect.poll(() => find('play', 'practice')).toBeTruthy();
  expect(new Set(sent.map((e) => e.player)).size).toBe(1);

  const { player } = sent[0];
  sent.length = 0;
  await page.reload();
  await expect.poll(() => find('visit')?.player).toBe(player);
});

test('a run with a cheat is not reported as one, and the upgrades stay the real ones', async ({ page }) => {
  const sent = await listen(page);
  await open(page, { ram: 0, owned: ['servo1'] });
  await page.click('#open-options');
  await page.fill('#code', 'IDKFA');
  await page.press('#code', 'Enter');
  await page.click('#options-close');
  await page.click('#play-defense');
  await page.click('#run');
  await page.evaluate(() => (window as any).game.startWave());
  await pass(page, 'game', 200);
  await expect(page.locator('#over')).toBeVisible();
  await page.click('#again');
  await page.click('#pause');
  await page.click('#play-practice');
  await expect.poll(() => sent.find((e) => e.name === 'play' && e.mode === 'practice')?.state.upgrades).toEqual(['servo1']);
  expect(sent.some((e) => e.name === 'run')).toBe(false);
});

test('a finished lot, throws in Practice and errors are reported', async ({ page }) => {
  const sent = await listen(page);
  await open(page);
  await page.click('#play-olympics');
  await play(page, 'olympics', '#lot', 600);
  await expect.poll(() => sent.find((e) => e.name === 'lot')?.data.best).toBeGreaterThan(0);

  await page.click('#pause');
  await page.click('#play-practice');
  for (let i = 0; i < 12; i++) {
    await page.evaluate(() => (window as any).practice.key(' '));
    await pass(page, 'practice', 2);
  }
  const thrown = await page.evaluate(() => (window as any).practice.state.thrown);
  expect(thrown).toBeGreaterThan(0);
  await played(page);
  await page.click('#pause');
  await page.click('#play-olympics');
  await expect.poll(() => sent.find((e) => e.name === 'time' && e.mode === 'practice')?.data.thrown).toBe(thrown);

  // Not thrown, as that would fail the test.
  await page.evaluate(() => { for (let i = 0; i < 3; i++) dispatchEvent(new ErrorEvent('error', { message: 'Broken arm' })); });
  await expect.poll(() => sent.filter((e) => e.name === 'error').map((e) => e.data.message)).toEqual(['Broken arm']);
});

test('wafers by type, zombies bonked and workers hit are counted, in unfinished games too', async ({ page }) => {
  const sent = await listen(page);
  const time = (mode: string) => sent.find((e) => e.name === 'time' && e.mode === mode)?.data;
  await open(page, { ram: 0, owned: ['servo1', 'explosive1'] });
  await page.click('#play-defense');
  const defense = await page.evaluate(async () => {
    const g = (window as any).game;
    const tossed: Record<string, number> = {};
    // Counted by what leaves the gripper.
    const held = () => g.robot.arms.map((a: any) => a.wafer).filter(Boolean);
    let before: any[] = [];
    g.startRun();
    for (let i = 0; i < 1800 && g.state.phase !== 'over'; i++) {
      if (i % 6 === 0) g.autoStep();
      g.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
      const now = held();
      for (const w of before) if (!now.includes(w)) tossed[w.kind ?? 'silicon'] = (tossed[w.kind ?? 'silicon'] ?? 0) + 1;
      before = now;
    }
    return tossed;
  });
  await played(page);
  await page.click('#pause');
  const { kills } = await page.evaluate(() => (window as any).game.state);
  expect(defense.explosive).toBeGreaterThan(0);
  expect(kills).toBeGreaterThan(0);

  await page.click('#play-olympics');
  await expect.poll(() => time('defense')).toMatchObject({ ...defense, bonked: kills });
  await page.evaluate(async () => {
    const o = (window as any).olympics;
    // The first two wafers meet someone on their way; everyone else keeps clear.
    for (let i = 0; i < 20000 && o.state.state !== 'done'; i++) {
      if (o.state.state === 'port' && i % 6 === 0) o.key(' ');
      if (o.state.state === 'held') void o.toss(0.6, 0.75, 0);
      o.crew.working.forEach((p: any, n: number) => { p.root.position.x = 100; if (!n && o.state.injured < 2) p.root.position.set(0, 0, -12); });
      o.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
  });
  await played(page);
  await page.click('#pause');
  await page.click('#play-practice');
  await expect.poll(() => time('olympics')).toMatchObject({ silicon: 8, injured: 2 });
});

test('nothing is sent from another address, or from the browser of the owner', async ({ page }) => {
  const sent = await listen(page, false);
  await open(page);
  await page.click('#play-defense');
  await page.unrouteAll();
  const own = await listen(page);
  await page.evaluate(() => { localStorage['wafer-games.stats-key'] = 'secret'; });
  await open(page);
  await page.click('#play-defense');
  await page.waitForTimeout(500);
  expect([...sent, ...own]).toEqual([]);
  expect(await page.evaluate(() => localStorage['wafer-games.player'])).toBeUndefined();
});

test('the statistics page asks for the key and shows the numbers as text', async ({ page }) => {
  const asked: string[] = [];
  await page.route('**/api/diagnostics?*', (route) => {
    asked.push(`${new URL(route.request().url()).search} ${route.request().headers().authorization}`);
    return route.fulfill({ json: {
      totals: [{ players: 40, fresh: 30, returned: 12, visits: 75, load: 3.2, score: 5200, metres: 41.5, streak: 14 }],
      days: [{ day: '2026-12-23', players: 25 }, { day: '2026-12-22', players: 15 }],
      modes: [{ mode: 'defense', players: 35, plays: 80, seconds: 30000 }, { mode: 'olympics', players: 12, plays: 15, seconds: 4000 }],
      runs: [{ runs: 70, seconds: 150, kills: 22 }], waves: [{ wave: 1, runs: 5 }, { wave: 4, runs: 40 }],
      lots: [{ lots: 9, best: 31, injured: 0.4 }], practice: [{ thrown: 50, closed: 20 }],
      counts: [{ silicon: 1400, explosive: 30, ricochet: 20, sic: null, bonked: 1540, injured: 4 }],
      badges: [{ id: 'first', players: 34 }], upgrades: [{ id: 'servo1', players: 20 }],
      devices: [{ touch: 0, players: 10, slow: 0, fps: 60 }, { touch: 1, players: 30, slow: null, fps: null }],
      countries: [{ country: 'IL', players: 38 }, { country: '', players: 2 }], shares: [{ way: 'whatsapp', times: 6 }],
      errors: [{ message: '<img src=x onerror=alert(1)>', times: 3, players: 1, last: 1_797_000_000_000 }],
    } });
  });
  await page.goto('/stats.html');
  await page.fill('#key', 'secret');
  await page.click('#login button');
  await expect(page.locator('dd').first()).toHaveText('40');
  await expect(page.locator('tr', { hasText: 'First Silicon' })).toContainText('34 · 85%');
  await expect(page.locator('tr', { hasText: 'Zombie attack' })).toContainText('35 · 80× · 8.3 h');
  const tile = (name: string) => page.locator('dl div', { hasText: name }).locator('dd');
  await expect(tile('Wafers tossed')).toHaveText('1,500');
  await expect(tile('Zombies bonked')).toHaveText('1,540');
  await expect(tile('Workers hit')).toHaveText('4');
  await expect(page.locator('section', { hasText: 'By type' }).locator('td')).toHaveText(['1,400 · 93%', '30 · 2%', '20 · 1%', '0 · 0%', '50 · 3%']);
  await expect(page.locator('tr', { hasText: '<img' })).toBeVisible();
  await expect(page.locator('main img')).toHaveCount(0);
  await page.selectOption('#days', '0');
  await expect.poll(() => asked).toEqual(['?days=30 Bearer secret', '?days=0 Bearer secret']);
});
