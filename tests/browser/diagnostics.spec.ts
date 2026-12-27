import { type Page, test as plain } from '@playwright/test';
import { atSite, expect, loaded, open, pass, play, test } from './game';

type Event = { player: string; name: string; mode?: string; data: Record<string, any>; state: { badges: string[]; upgrades: string[]; score: number } };

/** Collects what is sent. `real` makes the page believe that this server is the public address. */
async function listen(page: Page, real = true) {
  const sent: Event[] = [];
  if (real) await atSite(page);
  await page.route('**/api/diagnostics', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  return sent;
}

/** Time played is measured by the real clock, and less than a second is not sent. Waits for the frames that count (see `clock` in diagnostics.ts) and not for a fixed time, as the page may stand still after a game was played at full speed. */
const playForReal = (page: Page) => page.evaluate(() => new Promise<void>((done) => {
  let played = 0, last = 0;
  requestAnimationFrame(function frame(now) {
    const gap = last ? now - last : 0;
    last = now;
    if (gap <= 1000) played += gap;
    if (played < 1300) requestAnimationFrame(frame);
    else done();
  });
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

  await playForReal(page);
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

test('a page that was out of sight while it loaded reports the visit without a loading time', async ({ page }) => {
  const sent = await listen(page);
  await page.addInitScript(() => {
    let hidden = true;
    Object.defineProperty(document, 'hidden', { get: () => hidden });
    addEventListener('DOMContentLoaded', () => setTimeout(() => { hidden = false; document.dispatchEvent(new Event('visibilitychange')); }));
  });
  await open(page);
  await expect.poll(() => sent.find((e) => e.name === 'visit')?.data).toEqual({});
});

test('a run with a cheat is not reported as one, and the upgrades stay the real ones', async ({ page }) => {
  const sent = await listen(page);
  await open(page, { ram: 0, owned: ['servo1'] });
  await page.click('#open-options');
  await page.fill('#code', 'test upgrades');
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
    await page.evaluate(() => (window as any).practice.autoStep());
    await pass(page, 'practice', 2);
  }
  const thrown = await page.evaluate(() => (window as any).practice.state.thrown);
  expect(thrown).toBeGreaterThan(0);
  await playForReal(page);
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
  await playForReal(page);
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
      if (o.state.state === 'port' && i % 6 === 0) o.autoStep();
      if (o.state.state === 'held') void o.toss(0.6, 0.75, 0);
      o.crew.working.forEach((p: any, n: number) => { p.root.position.x = 100; if (!n && o.state.injured < 2) p.root.position.set(0, 0, -12); });
      o.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
  });
  await playForReal(page);
  await page.click('#pause');
  await page.click('#play-practice');
  await expect.poll(() => time('olympics')).toMatchObject({ silicon: 8, injured: 2 });
});

test('each weapon that fires is counted, but not with a cheat', async ({ page }) => {
  const sent = await listen(page);
  const weapons = ['laser', 'xray', 'litho', 'cryo', 'killall', 'emo', 'lock'];
  const fired = () => sent.filter((e) => e.name === 'time' && e.mode === 'defense').map((e) => weapons.map((w) => e.data[w] ?? 0));
  /** Fires every weapon at a zombie of its own. The second try finds the weapon reloading. */
  const fireAll = () => page.evaluate(async (weapons) => {
    const g = (window as any).game;
    g.startRun();
    g.startWave();
    weapons.forEach((w: string) => { Object.assign(g.weapons[w], { level: 1, shots: 9 }); });
    for (const w of weapons) {
      for (let i = 0; i < 300 && !g.zombies.walking.some((z: any) => z.exposed && z.distance < 90); i++) {
        g.update(1 / 30);
        for (let k = 0; k < 8; k++) await null;
      }
      for (let i = 0; i < 2; i++) {
        g.fire(w);
        if (w === 'laser' || w === 'xray') g.autoStep(); // Shoots at the nearest one.
      }
    }
  }, weapons);
  await open(page, { ram: 0, owned: ['servo1'] });
  await page.click('#play-defense');
  await fireAll();
  await playForReal(page);
  await page.click('#pause');
  await page.click('#play-practice');
  await expect.poll(fired).toEqual([[1, 1, 1, 1, 1, 1, 1]]);

  await page.click('#pause');
  await page.click('#open-options');
  await page.fill('#code', 'test upgrades');
  await page.press('#code', 'Enter');
  await page.click('#options-close');
  await page.click('#play-defense');
  await fireAll();
  await playForReal(page);
  await page.click('#pause');
  await page.click('#play-practice');
  await expect.poll(fired).toEqual([[1, 1, 1, 1, 1, 1, 1], [0, 0, 0, 0, 0, 0, 0]]);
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

const statsSwitch = (page: Page) => page.getByRole('switch', { name: 'Play statistics' });
async function choose(page: Page, on: boolean) {
  await page.click('#open-options');
  await statsSwitch(page).setChecked(on);
  await page.click('#options-close');
}
const playerOf = (page: Page) => page.evaluate(() => localStorage['wafer-games.player']);
const breakDown = (page: Page, message: string) => page.evaluate((m) => { dispatchEvent(new ErrorEvent('error', { message: m })); }, message);

test('with the statistics turned off nothing is sent, also after a reload, until they are turned on again', async ({ page }) => {
  const sent = await listen(page), names = () => sent.map((e) => e.name);
  await open(page);
  await page.click('#play-practice');
  await expect.poll(names).toEqual(['visit', 'play']);
  const { player } = sent[0];
  // What was played before is not sent later either.
  await playForReal(page);
  await page.click('#pause');
  await choose(page, false);
  await choose(page, true);
  await page.click('#play-practice');
  await expect.poll(names).toEqual(['visit', 'play', 'play']);

  await page.click('#pause');
  await choose(page, false);
  sent.length = 0;
  await page.click('#resume');
  await playForReal(page);
  await page.click('#pause');
  await page.evaluate(() => { navigator.clipboard.writeText = async () => {}; });
  await page.locator('#menu-share button').last().click();
  await breakDown(page, 'Broken arm');
  await page.click('#play-olympics');
  await play(page, 'olympics', '#lot', 600);
  await page.reload();
  await loaded(page);
  await breakDown(page, 'Broken blade');
  await page.click('#play-defense');
  await page.waitForTimeout(500);
  expect(sent).toEqual([]);
  expect(await playerOf(page)).toBe(player); // So that what was sent before can still be erased.

  await page.click('#pause');
  await choose(page, true);
  await breakDown(page, 'Broken blade');
  await page.click('#play-practice');
  await expect.poll(names).toEqual(['error', 'play']);
  expect(sent[0].player).toBe(player);
});

test('the statistics stay off after a reset and after deleting all data, which still erases what was sent', async ({ page }) => {
  const sent = await listen(page);
  await open(page);
  await expect.poll(() => sent.length).toBe(1);
  const { player } = sent[0];
  await choose(page, false);
  sent.length = 0;
  for (const button of ['#reset', '#erase']) {
    await page.click('#open-options');
    await page.click(button);
    await Promise.all([page.waitForEvent('load'), page.click(`${button}-yes`)]);
    await loaded(page);
  }
  await page.click('#open-options');
  await expect(statsSwitch(page)).not.toBeChecked();
  await page.click('#options-close');
  await page.click('#play-practice');
  await page.waitForTimeout(500);
  expect(sent).toEqual([{ player }]); // The request to erase it.
  expect(await playerOf(page)).toBeUndefined();
});

test('the choice counts at once in the other tabs of the browser', async ({ page, context }) => {
  const sent = await listen(page), tab = await context.newPage(), other = await listen(tab), names = () => other.map((e) => e.name);
  await open(page);
  await expect.poll(() => sent.length).toBe(1);
  await open(tab);
  await tab.click('#play-practice');
  await expect.poll(names).toEqual(['visit', 'play']);
  await playForReal(tab);
  await choose(page, false);
  await tab.click('#pause');
  await tab.click('#play-olympics');
  await tab.waitForTimeout(500);
  expect(names()).toEqual(['visit', 'play']);
  await playForReal(tab);
  await choose(page, true);
  await tab.click('#pause');
  await tab.click('#play-practice');
  await expect.poll(names).toEqual(['visit', 'play', 'play']); // Not the time played while they were off.
});

test('with Global Privacy Control the switch is off and says why, and nothing is sent', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }));
  const sent = await listen(page);
  await open(page);
  await page.click('#open-options');
  await expect(statsSwitch(page)).not.toBeChecked();
  await expect(statsSwitch(page)).toBeDisabled();
  await expect(statsSwitch(page)).toHaveAccessibleDescription('Off, because your browser sends Global Privacy Control. Privacy');
  await page.click('#options-close');
  await page.click('#play-practice');
  await page.waitForTimeout(500);
  expect(sent).toEqual([]);
  expect(await playerOf(page)).toBeUndefined();
});

test('the switch says so when the browser cannot remember that it is off', async ({ page }) => {
  const sent = await listen(page);
  await open(page);
  await expect.poll(() => sent.length).toBe(1);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
  await page.click('#open-options');
  await statsSwitch(page).uncheck();
  await expect(statsSwitch(page)).toHaveAccessibleDescription(/^Off until this page is closed/);
  await page.click('#options-close');
  await page.click('#play-practice');
  await page.waitForTimeout(500);
  expect(sent.length).toBe(1);
});

for (const [width, height] of [[390, 844], [320, 568]]) test(`the switch of the statistics fits a screen of ${width}x${height}, and works from the keyboard`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await open(page);
  await page.click('#open-options');
  await expect(statsSwitch(page)).toHaveAccessibleDescription('Sends how you play in this browser, to improve the game. Privacy');
  await page.focus('#code');
  for (let i = 0; i < 2; i++) await page.keyboard.press('Tab');
  await expect(statsSwitch(page)).toBeFocused();
  await expect(statsSwitch(page)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Space');
  await expect(statsSwitch(page)).not.toBeChecked();
  const inside = await page.evaluate(() => {
    const dialog = document.getElementById('options')!, { left, right } = dialog.getBoundingClientRect();
    return dialog.scrollWidth <= dialog.clientWidth && ['[for=send-stats]', '#send-stats', '#send-stats-about'].every((what) => {
      const r = dialog.querySelector(what)!.getBoundingClientRect();
      return r.width > 0 && r.left >= left && r.right <= right;
    });
  });
  expect(inside).toBe(true);
});

// Without the watch for errors, as these are expected.
for (const off of [false, true]) plain(`a game that cannot be loaded ${off ? 'sends nothing with the statistics turned off' : 'reports the error'}`, async ({ page }) => {
  const sent = await listen(page);
  if (off) await page.addInitScript(() => { localStorage['wafer-games.no-stats'] = 'yes'; });
  await page.route('**/src/main.ts*', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#loading p')).toContainText('could not start');
  await page.waitForTimeout(500);
  expect(sent.map((e) => e.name).slice(0, 1)).toEqual(off ? [] : ['error']);
});

test('the statistics page asks for the key and shows the numbers as text', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-23T12:00Z'));
  const asked: string[] = [];
  let storage: Record<string, number> | undefined;
  await page.route('**/api/diagnostics?*', (route) => {
    asked.push(`${new URL(route.request().url()).search} ${route.request().headers().authorization}`);
    return route.fulfill({ json: {
      ...(storage && { storage: [storage] }),
      totals: [{ players: 40, fresh: 30, returned: 12, visits: 75, score: 5200, metres: 41.5, streak: 14 }],
      before: [{ began: Date.parse('2026-10-01'), now: Date.parse('2026-12-23T12:00Z'), players: 20, visits: 100, seconds: 34000, fresh: 0 }],
      days: [{ day: '2026-12-23', players: 25, fresh: 5, visits: 30, defense: 600, olympics: 0, practice: 60 }, { day: '2026-12-21', players: 15, fresh: 15, visits: 45, defense: 600, olympics: 60, practice: 0 }],
      loads: [{ day: '2026-12-23', mouse1: 10, touch4: 8, touch9: 2 }, { day: '2026-12-21', touch3: 3 }],
      hours: [{ hour: 30, visits: 9 }], retention: [{ of1: 20, day1: 5, of2: 10, day2: 1, of3: 0, day3: 0 }],
      funnel: [{ visited: 40, played: 36, attacked: 35, runs1: 20, runs3: 10, runs10: 0 }],
      habits: [{ touch: 0, minutes: 5, fps: 55, players: 10 }, { touch: 1, minutes: 1, fps: 20, players: 30 }], throws: [{ metres: 20, lots: 4 }, { metres: 30, lots: 5 }],
      power: [{ upgrades: 0, runs: 60, wave: 3.5 }, { upgrades: 5, runs: 10, wave: 6 }], spread: [{ under10: 40, under50: 140, under90: 400 }],
      after: [{ wave: 4, runs: 20, again: 10, stopped: 5 }], attempts: [{ run: 1, players: 20, wave: 2.5, seconds: 60, better: 0 }, { run: 2, players: 12, wave: 4, seconds: 90, better: 9 }],
      modes: [{ mode: 'defense', players: 35, plays: 80, seconds: 30000 }, { mode: 'olympics', players: 12, plays: 15, seconds: 4000 }],
      runs: [{ runs: 70, seconds: 150, kills: 22 }], waves: [{ wave: 1, runs: 5, seconds: 45 }, { wave: 4, runs: 40, seconds: 150 }],
      lengths: [{ minutes: 0, runs: 7 }, { minutes: 2, runs: 63 }],
      progress: [{ wave5: 600, wave5_players: 9, wave10: null, wave10_players: 0, upgrades1: 120, upgrades1_players: 20 }],
      weapons: [{ laser: 90, laser_players: 8, xray: null, xray_players: 0, litho: null, litho_players: 0, cryo: null, cryo_players: 0, killall: null, killall_players: 0, emo: null, emo_players: 0, lock: null, lock_players: 0, explosive: 30, explosive_players: 3, ricochet: null, ricochet_players: 0, sic: null, sic_players: 0, taiko: null, taiko_players: 0 }],
      lots: [{ lots: 9, best: 31, injured: 0.4 }], practice: [{ thrown: 50, closed: 20 }],
      counts: [{ silicon: 1400, explosive: 30, ricochet: 20, sic: null, taiko: 6, bonked: 1540, injured: 4 }],
      badges: [{ id: 'first', players: 34 }], upgrades: [{ id: 'servo1', players: 20 }, { id: 'laser1', players: 10 }],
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
  await expect(tile('Wafers tossed')).toHaveText('1,506');
  await expect(tile('Zombies bonked')).toHaveText('1,540');
  await expect(tile('Workers hit')).toHaveText('4');
  await expect(page.locator('section', { hasText: 'By type' }).locator('td')).toHaveText(['1,400 · 93%', '30 · 2%', '20 · 1%', '0 · 0%', '6 · 0%', '50 · 3%']);
  await expect(tile('Typical load')).toHaveText('2.5 s');
  const cells = (title: string) => page.locator('section', { has: page.getByRole('heading', { name: title }) }).locator('tr');
  await expect(page.locator('dl div', { hasText: /^Players/ })).toContainText('+100% on the period before');
  await expect(page.locator('section', { hasText: 'What stands out' }).locator('li').first()).toContainText('15 of 40 (38%) try Zombie attack but never finish a run');
  await expect(cells('How hard it feels')).toHaveText(['Wave 450% again · 25% stopped · 20']);
  await expect(cells('Progression curve')).toHaveText(['Run 1Wave 2.5 · 1.0 min · 20', 'Run 2Wave 4.0 · 1.5 min · 12']);
  // The day without players is there too.
  await expect(cells('Players per day').nth(1)).toHaveText('2026-12-220 · 0 new');
  const hard = page.locator('section', { has: page.getByRole('heading', { name: 'How hard each wave is' }) });
  await expect(hard.locator('.bar')).toHaveCount(2);
  await hard.locator('svg').focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.tip')).toHaveText('Wave 4100%Ordinary wave40 of 40 runs');
  await expect(cells('where runs end')).toHaveText(['Wave 15 · 0.8 min', 'Wave 440 · 2.5 min']);
  await expect(cells('length of a run')).toHaveText(['Under 1 min7 · 10%', '2 min63 · 90%']);
  await expect(cells('Typical and slow loads')).toHaveText(['All2.5 s · 4.0 s · 9% slow', 'Mouse1.3 s · 1.4 s · 0% slow', 'Touch3.4 s · 16.8 s · 15% slow']);
  // The other day has too few visits.
  await expect(cells('Loading time per day')).toHaveText(['2026-12-231.5 s · 4.0 s · 20']);
  await expect(cells('How long loading takes').nth(4)).toHaveText('3–4 s0 mouse · 8 touch');
  await expect(cells('Time to progress')).toHaveText(['Wave 510.0 min · 9', '1 upgrade2.0 min · 20']);
  await expect(cells('who uses them').first()).toHaveText('Laser beam80% · 8 of 10');
  await expect(cells('how often').first()).toHaveText('Laser beam90× · 11.3 each');
  await expect(page.locator('tr', { hasText: '<img' })).toBeVisible();
  await expect(page.locator('main img')).toHaveCount(0);
  await page.selectOption('#days', '0');
  await expect.poll(() => asked).toEqual(['?days=30 Bearer secret', '?days=0 Bearer secret']);
  const message = page.locator('#message');
  await expect(message).toHaveText('Games played in this browser are not counted while the key is saved in it.');
  storage = { stored: 162_500, most: 180_000, kept: 1 };
  await page.selectOption('#days', '7');
  await expect(message).toContainText('these are the numbers of 12/23/2026');
  await expect(message).toContainText('The statistics are 90% full. Once they are full, new events are refused.');
  storage = { stored: 180_000, most: 180_000 };
  await page.selectOption('#days', '90');
  await expect(message).toHaveText(/in it\. The statistics are full: new events are refused until older ones are deleted\.$/);
});
