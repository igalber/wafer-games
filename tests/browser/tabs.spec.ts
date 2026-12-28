import type { Page } from '@playwright/test';
import { atSite, expect, loaded, play, state, test } from './game';

/* Two tabs of the game in one browser: neither may undo what is reached, set or erased in the other. Those with a sync link are in sync.spec.ts. */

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
/** Opens the game with nothing given, so with what the other tab has saved. */
const join = (tab: Page) => start(tab);
const read = (page: Page, key: string) => page.evaluate((key) => JSON.parse(localStorage[`wafer-games.${key}`] ?? 'null'), key);
const names = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('wafer-games.')).map((k) => k.slice(12)).sort());
const earn = (page: Page, gb: number) => page.evaluate((gb) => (window as any).game.progress.earn(gb), gb);
const buy = (page: Page, id: string) => page.evaluate(async (id) => {
  const { nodes, progress } = await import('/src/progress.ts' as string);
  return progress.buy(nodes.find((n: any) => n.id === id)) as boolean;
}, id);
/** Earns this achievement, and bonks so many zombies. */
const achieve = (page: Page, id: string, bonks: number) => page.evaluate(async ([id, bonks]) => {
  const { award, countBonk } = await import('/src/achievements.ts' as string);
  award(id);
  for (let i = 0; i < bonks; i++) countBonk();
}, [id, bonks] as const);
/** Presses a button that may be behind something else. */
const press = (page: Page, id: string) => page.evaluate((id) => document.getElementById(id)!.click(), id);
const progress = (page: Page) => page.evaluate(() => {
  const p = (window as any).game.progress;
  return { ram: p.ram as number, owned: [...p.bought].sort() as string[] };
});
/** What the browser does when the tab is put away or closed. */
const putAway = (page: Page) => page.evaluate(() => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
  document.dispatchEvent(new Event('visibilitychange'));
  dispatchEvent(new PageTransitionEvent('pagehide'));
});
/** Presses the button in the options, confirms, and waits until the page has been loaded again. */
async function erase(page: Page, what: 'reset' | 'erase') {
  await page.click('#open-options');
  await page.click(`#${what}`);
  await Promise.all([page.waitForEvent('load'), page.click(`#${what}-yes`)]);
  await loaded(page);
}
/** Ends a run at once with this score. */
const finish = (page: Page, score: number) => page.evaluate(async (score) => {
  const g = (window as any).game;
  g.startRun();
  g.startWave();
  g.score = score;
  for (let i = 0; i < 3000 && g.state.phase !== 'over'; i++) {
    g.update(1 / 30);
    for (let k = 0; k < 8; k++) await null;
  }
}, score);

test('what is earned and bought in two tabs adds up', async ({ page, tab }) => {
  await start(page, { 'progress-2': { ram: 1000, owned: ['servo1', 'laser1'], stock: {} } });
  await join(tab);
  await earn(page, 5);
  await expect.poll(async () => (await progress(tab)).ram).toBe(1005);
  await earn(tab, 7);
  await expect.poll(async () => (await progress(page)).ram).toBe(1012);
  expect(await buy(page, 'port1')).toBe(true); // For 24 GB.
  await expect.poll(async () => (await progress(tab)).ram).toBe(988);
  await earn(tab, 4);
  expect(await tab.evaluate(() => (window as any).game.progress.restock('laser', 2))).toBe(2); // For 140 GB.
  await expect.poll(() => read(page, 'progress-2')).toEqual({ ram: 852, owned: expect.arrayContaining(['laser1', 'port1', 'servo1']), stock: { laser: 2 } });
  await earn(page, 1);
  for (const p of [page, tab]) {
    await p.reload();
    await loaded(p);
    expect(await progress(p)).toEqual({ ram: 853, owned: ['laser1', 'port1', 'servo1'] });
    expect(await p.evaluate(() => (window as any).game.progress.stock('laser'))).toBe(3);
  }
});

test('the same RAM is not spent in two tabs, and the open web shows what is left', async ({ page, tab }) => {
  await start(page, { 'progress-2': { ram: 30, owned: ['servo1'], stock: {} } });
  await join(tab);
  for (const p of [page, tab]) await p.click('#play-defense');
  await expect(tab.locator('#tree-ram')).toHaveText('30 GB');
  await page.locator('#world button[aria-label^="Load port"]').click();
  await page.click('#buy');
  await expect(page.locator('#tree-ram')).toHaveText('6 GB');
  await expect(tab.locator('#tree-ram')).toHaveText('6 GB');
  await expect(tab.locator('#world button[data-state=owned]')).toHaveCount(2);
  expect(await buy(tab, 'port1')).toBe(false);
  expect(await buy(tab, 'wafer1')).toBe(false); // It could be paid with what there was.
  expect(await progress(tab)).toEqual({ ram: 6, owned: ['port1', 'servo1'] });
  expect(await read(page, 'progress-2')).toMatchObject({ ram: 6, owned: ['servo1', 'port1'] });
});

test('achievements and zombies bonked in two tabs are all kept', async ({ page, tab }) => {
  await start(page, { 'achievements-2': { done: ['fly'], bonks: 10 } });
  await join(tab);
  await achieve(page, 'edge', 1);
  await expect.poll(async () => (await read(tab, 'achievements-2')).bonks).toBe(11);
  await achieve(tab, 'blast', 2);
  await expect.poll(async () => (await read(page, 'achievements-2')).bonks).toBe(13);
  await achieve(page, 'edge', 1);
  const all = await read(page, 'achievements-2');
  expect({ ...all, done: all.done.sort() }).toEqual({ done: ['blast', 'edge', 'first', 'fly'], bonks: 14 });
  await expect(tab.locator('#badge-count')).toContainText('4 of');
});

test('runs, throws and streaks of two tabs are all listed, and a record is never replaced by less', async ({ page, tab }) => {
  await start(page);
  await join(tab);
  await finish(page, 5000);
  await expect.poll(() => read(tab, 'best-score-2')).toBe(5000);
  await finish(tab, 300);
  await expect(tab.locator('#over-text')).toContainText('Score: 300');
  await expect.poll(async () => (await read(page, 'scores-2')).runs.length).toBe(2);
  await finish(page, 700);
  expect((await read(page, 'scores-2')).runs.map((r: any) => r.score)).toEqual([5000, 300, 700]); // And none from "earlier".
  expect(await read(page, 'best-score-2')).toBe(5000);

  await page.evaluate(() => { const { scores } = (window as any).game; scores.addThrow(30); scores.keepStreak(3, null); });
  await expect.poll(async () => (await read(tab, 'scores-2')).streaks.length).toBe(1);
  await tab.evaluate(() => { const { scores } = (window as any).game; scores.addThrow(20); scores.keepStreak(4, null); });
  await expect.poll(async () => (await read(page, 'scores-2')).streaks.length).toBe(2);
  const { runs, throws, streaks } = await read(page, 'scores-2');
  expect([runs.length, throws.map((m: any) => m.value), streaks.map((m: any) => m.value)]).toEqual([3, [30, 20], [4, 3]]);
  await press(page, 'open-scores');
  await expect(page.locator('#scores table[aria-label="Olympics"] tbody tr')).toHaveCount(2);
});

test('settings from two tabs are all kept, and show in both', async ({ page, tab }) => {
  await page.route('**/api/board', (route) => route.fulfill({ status: 204 }));
  await tab.route('**/api/board', (route) => route.fulfill({ status: 204 }));
  await start(page);
  await join(tab);
  await page.click('#open-options');
  await page.fill('#name', 'Dana');
  await page.press('#name', 'Enter');
  await expect(tab.locator('#menu-name')).toHaveText('Dana');
  await tab.click('#open-options');
  await expect(tab.locator('#name')).toHaveValue('Dana');
  await tab.fill('#volume', '40');
  await expect.poll(async () => (await read(page, 'options')).volume).toBe(0.4);
  await page.click('#hide-tips');
  await expect(tab.locator('#hud')).toHaveClass(/no-tips/);
  expect(await read(page, 'options')).toMatchObject({ name: 'Dana', volume: 0.4, hideTips: true });
  await tab.click('#options-close');
  await tab.click('#mute');
  await expect(page.locator('#mute')).toHaveText('Unmute');
});

test('open options show what is changed in another tab, but leave alone a name that is being typed', async ({ page, tab }) => {
  for (const p of [page, tab]) await p.route('**/api/board', (route) => route.fulfill({ status: 204 }));
  await start(page);
  await join(tab);
  for (const p of [page, tab]) await p.click('#open-options');
  await page.fill('#name', 'Dana');
  await page.press('#name', 'Enter');
  await expect(tab.locator('#name')).toHaveValue('Dana');
  await page.fill('#volume', '40');
  await expect(tab.locator('#volume')).toHaveValue('40');
  await expect(tab.locator('#volume-level')).toHaveText('40%');
  await tab.fill('#name', 'Dan');
  await page.uncheck('#on-world');
  await page.check('#hide-tips');
  await page.selectOption('#country', 'JP');
  await expect(tab.locator('#on-world')).not.toBeChecked();
  await expect(tab.locator('#hide-tips')).toBeChecked();
  await expect(tab.locator('#country')).toHaveValue('JP');
  await expect(tab.locator('#name')).toHaveValue('Dan');
  // Nor one that was refused and is still to be corrected.
  await tab.fill('#name', 'Shit');
  await tab.press('#name', 'Enter');
  await page.uncheck('#hide-tips');
  await expect(tab.locator('#hide-tips')).not.toBeChecked();
  await expect(tab.locator('#name')).toHaveValue('Shit');
  await expect(tab.locator('#name-status')).toContainText('did not pass');
  expect((await read(page, 'options')).name).toBe('Dana');
});

const FULL = {
  'progress-2': { ram: 100, owned: ['servo1', 'port1'], stock: {} }, 'achievements-2': { done: ['first'], bonks: 40 }, 'best-score-2': 900, best: 20, 'best-streak': 5,
  'scores-2': { runs: [{ at: 5, score: 900, wave: 6, kills: 40, ram: 30, upgrades: 2 }], throws: [], streaks: [] }, options: { volume: 0.4, times: { volume: 5 } },
};
for (const playing of [false, true]) {
  test(`starting over in one tab is not undone by another ${playing ? 'in the middle of a run' : 'on the menu'}`, async ({ page, tab }) => {
    await start(page, FULL);
    await join(tab);
    if (playing) {
      await tab.click('#play-defense');
      await tab.click('#run');
      await tab.evaluate(() => (window as any).game.startWave());
    }
    await erase(page, 'reset');
    await expect(tab.locator('#menu-score')).toHaveText('Best 0'); // It has been loaded again.
    await loaded(tab);
    await earn(tab, 3);
    await putAway(tab);
    await expect.poll(() => read(page, 'progress-2')).toEqual({ ram: 3, owned: [], stock: {} });
    for (const key of ['achievements-2', 'best-score-2', 'best', 'best-streak', 'scores-2']) expect(await read(page, key), key).toBeNull();
    expect((await read(page, 'options')).volume).toBe(0.4);
  });
}

/** The page does not get the events from other tabs, as when the browser has put it to sleep. To be called before it is opened, so that this listener comes before those of the game. */
const sleepy = (page: Page) => page.addInitScript(() => addEventListener('storage', (e) => e.stopImmediatePropagation()));

test('a page that the browser has kept aside catches up when it is shown again', async ({ page, tab }) => {
  const shownAgain = () => tab.evaluate(() => { dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
  await start(page, FULL);
  await sleepy(tab);
  await join(tab);
  await finish(page, 5000);
  expect(await buy(page, 'wafer1')).toBe(true);
  await page.evaluate(async () => (await import('/src/settings.ts' as string)).change('name', 'Dana'));
  await expect.poll(() => read(tab, 'options')).toMatchObject({ name: 'Dana' });
  await expect(tab.locator('#menu-score')).toHaveText('Best 900');
  await shownAgain();
  await expect(tab.locator('#menu-score')).toHaveText('Best 5000');
  await expect(tab.locator('#menu-name')).toHaveText('Dana');
  expect(await tab.evaluate(() => (window as any).game.progress.level('wafer'))).toBe(1);
  await press(page, 'pause');
  await erase(page, 'reset');
  await expect.poll(() => read(tab, 'progress-2')).toBeNull();
  await shownAgain().catch(() => {}); // The page may be loaded again at once.
  await expect(tab.locator('#menu-score')).toHaveText('Best 0');
});

test('what one tab erases is not stored again by another that has not heard of it yet', async ({ page, tab }) => {
  await start(page, FULL);
  await sleepy(tab);
  await join(tab);
  await tab.evaluate(() => { (window as any).before = true; });
  await erase(page, 'reset');
  await expect.poll(() => read(tab, 'progress-2')).toBeNull();
  expect(await tab.evaluate(() => (window as any).before)).toBe(true);
  const again = tab.waitForEvent('load', { timeout: 20_000 });
  await tab.evaluate(() => { const { progress, scores } = (window as any).game; progress.earn(3); scores.addThrow(4); }).catch(() => {}); // The page may be loaded again at once.
  await again;
  await loaded(tab);
  for (const key of ['progress-2', 'achievements-2', 'scores-2']) expect(await read(page, key), key).toBeNull();
});

test('deleting all data in one tab leaves nothing behind, whatever another tab does', async ({ page, tab }) => {
  for (const p of [page, tab]) {
    await atSite(p);
    await p.route('**/api/board', (route) => route.fulfill({ status: 204 }));
    await p.route('**/api/ticket', (route) => route.fulfill({ json: {} }));
  }
  await start(page, { ...FULL, options: { name: 'Dana', board: 'k'.repeat(22), times: { name: 5, board: 5 } } });
  await join(tab);
  await tab.click('#play-defense');
  await tab.click('#run');
  await tab.evaluate(() => (window as any).game.startWave());
  const id = await page.evaluate(() => localStorage['wafer-games.player'] as string), sent: string[] = [];
  expect(id).toBeTruthy();
  await page.click('#open-options');
  await page.click('#erase');
  tab.on('request', (r) => { if (r.url().includes('/api/')) sent.push(`${r.method()} ${r.url()} ${r.postData()}`); });
  await Promise.all([page.waitForEvent('load'), page.click('#erase-yes')]);
  await loaded(page);
  await expect(tab.locator('#menu-score')).toHaveText('Best 0');
  await loaded(tab);
  await putAway(tab);
  await expect(tab.locator('#menu-name')).toBeHidden();
  expect(await names(page)).toEqual(['board-own', 'fresh-start', 'player', 'sync-hint']); // As for a new player.
  expect(await page.evaluate(() => localStorage['wafer-games.player'])).not.toBe(id);
  for (const secret of [id, 'k'.repeat(22), 'Dana']) expect(sent.join('\n')).not.toContain(secret);
});

test('upgrades bought in another tab wait for the end of the run', async ({ page, tab }) => {
  await start(page, { 'progress-2': { ram: 1000, owned: ['servo1'], stock: {} } });
  await join(tab);
  await tab.click('#play-defense');
  await tab.click('#run');
  await expect.poll(async () => (await state(tab)).phase).toBe('ready');
  const level = (p: Page) => p.evaluate(() => { const g = (window as any).game; return [g.progress.level('port'), g.stations.length] as number[]; });
  expect(await buy(page, 'port1')).toBe(true);
  await expect.poll(async () => (await progress(tab)).owned).toEqual(['port1', 'servo1']); // Saved, so it is not lost,
  expect(await level(tab)).toEqual([0, 1]); // but it does not count yet.
  await earn(tab, 2);
  expect(await level(tab)).toEqual([0, 1]);
  await expect.poll(() => read(page, 'progress-2')).toMatchObject({ ram: 978, owned: expect.arrayContaining(['port1', 'servo1']) });
  await finish(tab, 10);
  await tab.evaluate(() => (window as any).game.startRun());
  expect(await level(tab)).toEqual([1, 2]);
});

test('with a cheat in one tab the other goes on as before', async ({ page, tab }) => {
  await start(page, { 'progress-2': { ram: 100, owned: ['servo1'], stock: {} } });
  await join(tab);
  await page.click('#open-options');
  await page.fill('#code', 'test upgrades');
  await page.press('#code', 'Enter');
  await expect(page.locator('#cheat')).toBeVisible();
  await earn(page, 50);
  await earn(tab, 5);
  await expect.poll(() => read(page, 'progress-2')).toMatchObject({ ram: 105, owned: ['servo1'] });
  expect(await tab.evaluate(() => (window as any).game.progress.cheating)).toBe(false);
  await page.click('#cheat-off');
  await earn(page, 1);
  expect(await progress(page)).toEqual({ ram: 106, owned: ['servo1'] });
});

test('what a later version has saved stays when this one adds to it', async ({ page, tab }) => {
  await start(page, { 'progress-2': { ram: 100, owned: ['servo1'], stock: {} }, 'achievements-2': { done: ['fly'], bonks: 1 } });
  await join(tab);
  // As by a tab with a later version.
  await tab.evaluate(() => {
    localStorage['wafer-games.progress-2'] = JSON.stringify({ ram: 40, owned: ['servo1', 'later1'], stock: { later: 2 }, pets: 3 });
    localStorage['wafer-games.achievements-2'] = JSON.stringify({ done: ['fly', 'later'], bonks: 2 });
    localStorage['wafer-games.options'] = JSON.stringify({ volume: 0.4, later: 7, times: { volume: 5, later: 6 } });
  });
  await expect.poll(async () => (await read(page, 'options'))?.later).toBe(7);
  await earn(page, 5);
  await achieve(page, 'fly', 1);
  await page.click('#open-options');
  await page.click('#hide-tips');
  expect(await read(page, 'progress-2')).toEqual({ ram: 45, owned: expect.arrayContaining(['servo1', 'later1']), stock: { later: 2 }, pets: 3 });
  expect(await read(page, 'achievements-2')).toEqual({ done: expect.arrayContaining(['fly', 'later', 'first']), bonks: 3 });
  expect(await read(page, 'options')).toMatchObject({ volume: 0.4, hideTips: true, later: 7, times: { later: 6 } });
});

for (const how of ['blocked', 'full'] as const) {
  test(`with a storage that is ${how}, the game goes on until the page is closed`, async ({ page }) => {
    await page.addInitScript((how) => {
      const fail = () => { throw new DOMException('', how === 'full' ? 'QuotaExceededError' : 'SecurityError'); };
      if (how === 'full') Storage.prototype.setItem = fail;
      else Object.defineProperty(window, 'localStorage', { get: fail });
    }, how);
    await page.goto('/');
    await loaded(page);
    await earn(page, 30);
    expect(await buy(page, 'servo1')).toBe(true);
    await earn(page, 5);
    const { ram, owned } = await progress(page);
    expect(owned).toEqual(['servo1']);
    await finish(page, 500);
    await expect(page.locator('#over-text')).toContainText('New best score: 500');
    await finish(page, 200);
    await expect(page.locator('#over-text')).toContainText('Score: 200');
    expect((await progress(page)).ram).toBe(ram);
    await page.evaluate(() => { const { scores } = (window as any).game; scores.addThrow(3); });
    await press(page, 'open-scores');
    await expect(page.locator('#scores table[aria-label="Zombie attack"] tbody tr')).toHaveCount(2);
  });
}

test('the World board: who has left it in one tab is not put back by another, and no waiting result is lost', async ({ page, tab }) => {
  const sent: any[] = [];
  let down = true;
  for (const p of [page, tab]) {
    p.removeAllListeners('console'); // The server is down at first.
    await p.route('**/api/ticket', (route) => route.fulfill({ json: { ticket: `${Date.now()}.x.y` } }));
    await p.route('**/api/board', (route) => {
      if (route.request().method() !== 'GET') sent.push({ method: route.request().method(), ...route.request().postDataJSON() });
      return route.fulfill({ status: down ? 503 : 204 });
    });
  }
  await start(page, { options: { name: 'Dana', board: 'k'.repeat(22), times: { name: 5, board: 5 } }, 'board-2': { key: 'k'.repeat(22), profile: '', sent: {}, waiting: {}, into: '' } });
  await join(tab);
  await finish(page, 5000);
  await expect.poll(async () => Object.keys((await read(tab, 'board-2')).waiting)).toEqual(['defense']);
  await tab.click('#play-olympics');
  await play(tab, 'olympics', '#lot', 300);
  await expect.poll(async () => Object.keys((await read(page, 'board-2')).waiting).sort()).toEqual(['defense', 'olympics']);

  down = false;
  await press(page, 'open-options');
  await page.click('#on-world');
  await expect.poll(async () => (await read(tab, 'options')).board).toBe('');
  await expect.poll(() => sent.at(-1)?.method).toBe('DELETE');
  sent.length = 0;
  await press(tab, 'play-defense');
  await finish(tab, 9000);
  await tab.waitForTimeout(300);
  expect(sent).toEqual([]);
  expect((await read(tab, 'options')).board).toBe('');
});
test('the World board: nothing is sent with a key that has been deleted in another tab, even before this one hears of it', async ({ page, tab }) => {
  const key = 'k'.repeat(22), sent: string[] = [];
  for (const p of [page, tab]) {
    await p.route('**/api/ticket', (route) => route.fulfill({ json: { ticket: `${Date.now()}.x.y` } }));
    await p.route('**/api/board', (route) => route.fulfill({ status: 204 }));
  }
  await start(page, { options: { name: 'Dana', board: key, times: { name: 5, board: 5 } } });
  await sleepy(tab);
  await join(tab);
  const ticket = tab.waitForResponse('**/api/ticket');
  await tab.evaluate(() => { const g = (window as any).game; g.startRun(); g.startWave(); g.score = 9000; });
  await ticket;
  await erase(page, 'erase');
  tab.on('request', (r) => { if (r.url().includes('/api/')) sent.push(`${r.method()} ${r.url()} ${r.postData()}`); });
  const again = tab.waitForEvent('load', { timeout: 20_000 });
  await tab.evaluate(async () => {
    const g = (window as any).game;
    for (let i = 0; i < 3000 && g.state.phase !== 'over'; i++) {
      g.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
  }).catch(() => {}); // The page is loaded again.
  await again;
  await loaded(tab);
  expect(sent.join('\n')).not.toContain(key);
});
