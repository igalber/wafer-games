import type { Page } from '@playwright/test';
import { onRequestDelete, onRequestPost, onRequestPut } from '../../functions/api/save';
import { SITE } from '../../functions/shared';
import { keysOf, total, unseal } from '../../src/save';
import { type Item, SAVED } from '../../src/storage';
import { database } from '../unit/d1';
import { atSite, expect, loaded, state, test } from './game';

/* Two devices and the real function, with a database in memory. */

let db: ReturnType<typeof database>;
let requests: { method: string; body: string; status: number }[];
const stored = () => requests.filter((r) => r.method === 'PUT' && r.status === 200).length;
/** The status that the server answers with instead of doing anything, or 0. */
let broken: number;
/** Answers wait for this one, though the server has already done what was asked. */
let held: Promise<void> | null;
/** Holds all answers back until the function that it returns is called. */
const hold = () => { let release!: () => void; held = new Promise((done) => { release = () => { held = null; done(); }; }); return release; };
/** All RAM ever earned, as saved on the server under this link. */
const savedRam = async (link: string) => {
  const keys = await keysOf(link.slice(-22));
  return total((await unseal(keys, db.sqlite.prepare('SELECT data FROM saves WHERE id = ?').get(keys.id)!.data as string)).devices)[0];
};
test.beforeEach(() => {
  db = database();
  requests = [];
  broken = 0;
  held = null;
});
test.afterEach(() => db.sqlite.close());

async function connect(page: Page) {
  await page.route('**/api/board', (route) => route.fulfill({ status: 204 })); // A name puts the player on the World board.
  await page.route('**/api/save', async (route) => {
    const method = route.request().method(), body = route.request().postData()!;
    if (broken) {
      requests.push({ method, body, status: broken });
      const status = broken;
      await held;
      return route.fulfill({ status, body: '{}' });
    }
    const run = { POST: onRequestPost, PUT: onRequestPut, DELETE: onRequestDelete }[method]!;
    const answer = await run({ env: { DB: db.DB as any }, request: new Request(`${SITE}/api/save`, { method, headers: { Origin: SITE }, body }) });
    requests.push({ method, body, status: answer.status });
    await held;
    await route.fulfill({ status: answer.status, body: await answer.text() });
  });
  // Text that is copied is kept here, as the clipboard is shared by all pages.
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { (window as any).copied = s; } } }));
}
/** What the browser logs for an answer such as 409 or 410 would fail the test. */
const allowRefusals = (page: Page) => { page.removeAllListeners('console'); };

type Reached = { ram?: number; owned?: string[]; done?: string[]; bonks?: number; score?: number; metres?: number; scores?: object };
/** Opens a device on which this has been reached. */
async function start(page: Page, { ram = 0, owned = [], done = [], bonks = 0, score = 0, metres = 0, scores }: Reached = {}, address = '/') {
  await connect(page);
  await page.addInitScript((items) => {
    if (sessionStorage.given) return; // A reload keeps what the game saved, or erased.
    sessionStorage.given = 'yes';
    for (const [key, value] of Object.entries(items)) localStorage[`wafer-games.${key}`] = value;
  }, { 'progress-3': JSON.stringify({ ram, owned, stock: {} }), 'achievements-2': JSON.stringify({ done, bonks }), 'best-score-2': String(score), best: String(metres), ...(scores && { 'scores-2': JSON.stringify(scores) }) });
  await page.goto(address);
  await loaded(page);
}
async function createLink(page: Page) {
  await page.click('#open-options');
  await page.click('#sync-on');
  await expect(page.locator('#sync-status')).toHaveText('The link is ready.');
  await page.locator('#sync-share').getByRole('button', { name: 'Copy link' }).click();
  const link = await page.evaluate(() => (window as any).copied as string);
  expect(link).toMatch(/^[^#]+\/#sync=[\w-]{22}$/);
  expect(link.split('#')[0]).toBe(await page.locator('meta[property="og:url"]').getAttribute('content'));
  await page.click('#options-close');
  return `/${new URL(link).hash}`;
}
const progress = (page: Page) => page.evaluate(() => {
  const p = (window as any).game.progress;
  return { ram: p.ram as number, owned: [...p.bought].sort() as string[] };
});
const bonks = (page: Page) => page.evaluate(() => JSON.parse(localStorage['wafer-games.achievements-2']).bonks as number);
const earn = (page: Page, gb: number) => page.evaluate((gb) => (window as any).game.progress.earn(gb), gb);
/** As when the player goes to another app, and comes back after some minutes. */
const hide = (page: Page, hidden: boolean) => page.evaluate((hidden) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  if (!hidden) { const now = Date.now; Date.now = () => now() + 300_000; }
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

test('a link brings progress, options and the name to another device, which adds what it had', async ({ page, other }) => {
  await start(page, { ram: 100, owned: ['servo1', 'port1'], done: ['first'], bonks: 40, score: 900, metres: 20 });
  await page.click('#open-options');
  await page.fill('#name', '  Dana   Levi ');
  await page.press('#name', 'Enter');
  await expect(page.locator('#name')).toHaveValue('Dana Levi');
  await page.fill('#volume', '40');
  await page.click('#options-close');
  await expect(page.locator('#menu-name')).toHaveText('Dana Levi');
  const link = await createLink(page);

  await start(other, { ram: 20, owned: ['servo1', 'laser1'], done: ['edge'], bonks: 5, score: 300, metres: 41.5 }, link);
  await expect(other.locator('#join-title')).toHaveText('Load this save?');
  await expect(other.locator('#join-saves tr').nth(1)).toHaveText('NicknameDana Levi–');
  await expect(other.locator('#join-saves tr').nth(2)).toHaveText('RAM earned132 GB92 GB');
  expect(new URL(other.url()).hash).toBe(''); // The secret does not stay in the address bar.
  await other.click('#join-yes');
  // 132 GB were earned on the first device, the more of the two; the three nodes cost 96.
  expect(await progress(other)).toEqual({ ram: 36, owned: ['laser1', 'port1', 'servo1'] });
  await expect(other.locator('#menu-name')).toHaveText('Dana Levi');
  await expect(other.locator('#menu-score')).toHaveText('Best 900');
  await expect(other.locator('#menu-far')).toHaveText('Best 41.5 m');
  expect(await bonks(other)).toBe(40);
  await expect(other.locator('#badge-count')).toContainText('3 of'); // The long throw had earned one more.
  await other.click('#open-options');
  await expect(other.locator('#volume')).toHaveValue('40');
  await expect(other.locator('#sync-status')).toHaveText('Synced.');

  // The first one gets it when it is opened again.
  await page.reload();
  await loaded(page);
  await expect(page.locator('#menu-far')).toHaveText('Best 41.5 m');
  await expect(page.locator('#badge-count')).toContainText('3 of');
  expect(await progress(page)).toEqual({ ram: 36, owned: ['laser1', 'port1', 'servo1'] });

  // The server has seen neither the key nor anything that can be read.
  const seen = JSON.stringify(requests) + JSON.stringify(db.sqlite.prepare('SELECT * FROM saves').all());
  for (const secret of [link.slice(-22), 'Dana', 'servo1']) expect(seen).not.toContain(secret);
});

test('everything that the list of saved items marks as synced reaches the other device', async ({ page, other }) => {
  /** For each item something that no new device has, in every field. */
  const GIVEN: Record<string, any> = {
    progress: { ram: 70, owned: ['laser1', 'port1', 'power1', 'servo1'], stock: { laser: 2 }, wave: 23, peak: [3, 0, 0, 1, 0, 1, 2] },
    achievements: { bonks: 7, done: ['edge', 'first'] },
    score: 900, metres: 20.5, streak: 6,
    scores: { runs: [{ at: 5, score: 900, wave: 6, kills: 40, ram: 30, upgrades: 2 }], throws: [{ at: 6, value: 20.5 }], streaks: [{ at: 7, value: 6 }] },
    nights: { nights: [[8, 310, 120]] },
    options: { volume: 0.4, hideTips: true, camera: 'tactical', name: 'Dana', country: 'IL', board: 'k'.repeat(22), freshTold: true, night: true, times: { volume: 1, hideTips: 2, camera: 3, name: 4, country: 5, board: 6, freshTold: 7, night: 1 } },
  };
  const synced = Object.entries<Item>(SAVED).filter(([, item]) => item.sync.length);
  expect(Object.keys(GIVEN).sort(), 'src/storage.ts marks these items as synced, so each needs an example in this test').toEqual(synced.map(([key]) => key).sort());
  await page.addInitScript((items) => {
    if (sessionStorage.filled) return;
    sessionStorage.filled = 'yes';
    for (const [name, value] of Object.entries(items)) localStorage[name] = JSON.stringify(value);
  }, Object.fromEntries(synced.map(([key, { name }]) => [name, GIVEN[key]])));
  /** What is saved, with all lists of words in the same order. */
  const there = (p: Page) => p.evaluate((names) => Object.fromEntries(names.map(([key, name]) => [key, JSON.parse(localStorage[name] ?? 'null', (_, v) => (Array.isArray(v) && typeof v[0] === 'string' ? v.sort() : v))])), synced.map(([key, { name }]) => [key, name]));
  await connect(page);
  await page.goto('/');
  await loaded(page);
  // Those with several fields are saved once more by the game, with all that it knows.
  await page.evaluate(() => { const { progress, scores } = (window as any).game; progress.earn(0); scores.keepStreak(1, null); });
  await page.click('#open-options');
  await page.fill('#volume', '40');
  await page.click('#options-close');
  const had = await there(page);
  await start(other, {}, await createLink(page));
  await other.click('#join-yes');
  const got = await there(other);
  for (const key of ['progress', 'achievements']) { // How much of the counter is from the others is another number on each device.
    expect(got[key].others).toEqual([expect.any(Number), expect.any(String)]); // Sorted, as all lists here.
    delete got[key].others;
  }
  for (const [key, { name, sync }] of synced) {
    if (Object(GIVEN[key]) === GIVEN[key]) expect(Object.keys(had[key]).sort(), `${name} has other fields than this test: give the new ones an example`).toEqual(Object.keys(GIVEN[key]).sort());
    expect(got[key], `${name} is marked as synced in src/storage.ts (${sync.join(', ')}), but not all of it has arrived. It must be in \`clean\` and \`merge\` (save.ts), and in \`collect\` and \`put\` (sync.ts)`).toEqual(had[key]);
  }
  const { options, scores } = GIVEN;
  expect(had, 'the game has taken all examples').toMatchObject({ ...GIVEN, options: { ...options, times: { ...options.times, volume: expect.any(Number) } }, scores: { ...scores, streaks: [...scores.streaks, { value: 1 }] } });
});

test('a name against the rules is refused where it is typed, and dropped when it comes with a link', async ({ page, other }) => {
  await start(page, { ram: 5 });
  await page.click('#open-options');
  const name = page.locator('#name'), status = page.locator('#name-status');
  await name.fill('Dana');
  await name.press('Enter');
  for (const [typed, answer] of [['דנה', 'English letters'], ['sh1t happens', 'did not pass inspection']]) {
    await name.fill(typed);
    await name.press('Enter');
    await expect(status).toContainText(answer);
    await expect(name).toHaveValue(typed); // Left there to be corrected.
    await expect(page.locator('#menu-name')).toHaveText('Dana');
  }
  await page.click('#options-close');
  await page.click('#open-options');
  await expect(name).toHaveValue('Dana');
  await expect(status).toBeEmpty();
  await page.click('#options-close');

  // Someone changed the game to send it anyway.
  const link = await createLink(page);
  await page.evaluate(async (hash) => {
    const { keyIn, keysOf, seal, unseal } = await import('/src/save.ts' as string);
    const keys = await keysOf(keyIn(hash));
    const send = async (method: string, body: object) => (await fetch('api/save', { method, body: JSON.stringify({ id: keys.id, ...body }) })).json();
    const { version, data } = await send('POST', {}), save = await unseal(keys, data);
    save.settings.name[0] = 'Mr Shit';
    await send('PUT', { version, data: await seal(keys, save) });
  }, link.slice(1));
  await start(other, {}, link);
  await expect(other.locator('#join-saves tr').nth(1)).toHaveText('Nickname––');
  await other.click('#join-yes');
  await expect(other.locator('#menu-name')).toBeHidden();
  await other.click('#open-options');
  await expect(other.locator('#name')).toHaveValue('');
});

test('what two devices earn at the same time is added up, once', async ({ page, other }) => {
  allowRefusals(page);
  allowRefusals(other);
  await start(page, { ram: 100, owned: ['servo1'] });
  const link = await createLink(page);
  await start(other, { bonks: 1 }, link); // With nothing at all it would not be listed yet.
  await other.click('#join-yes');
  await expect.poll(stored).toBe(2); // The link, and the second device in it.
  expect((await progress(other)).ram).toBe(100);
  await earn(page, 10);
  await earn(other, 5);
  // Each has missed what the other one stored last, is told so, and tries again with both.
  await hide(page, true);
  await expect.poll(stored).toBe(3);
  await hide(other, true);
  await expect.poll(async () => (await progress(other)).ram).toBe(115);
  await expect.poll(stored).toBe(4);
  expect(requests.filter((r) => r.status === 409)).toHaveLength(2);
  await hide(page, false);
  await expect.poll(async () => (await progress(page)).ram).toBe(115);
  for (let i = 0; i < 2; i++) for (const device of [page, other]) {
    await device.reload();
    await loaded(device);
    expect((await progress(device)).ram).toBe(115);
  }
});

test('an upgrade from another device does not change a run that is under way', async ({ page, other }) => {
  await start(page, { ram: 200, owned: ['servo1'] });
  const link = await createLink(page);
  await page.click('#play-defense');
  await page.click('#run');
  await start(other, {}, link);
  await other.click('#join-yes');
  await other.click('#play-defense');
  await other.locator('#world button[data-state=ready]').first().click();
  await other.click('#buy');
  const bought = (await progress(other)).owned;
  expect(bought).toHaveLength(2);
  const already = stored();
  await hide(other, true);
  await expect.poll(stored).toBeGreaterThan(already);

  const before = requests.length;
  await hide(page, false);
  await expect.poll(() => requests.length).toBeGreaterThan(before);
  await page.waitForTimeout(500);
  expect((await progress(page)).owned).toEqual(['servo1']);
  expect((await state(page)).phase).not.toBe('tree');
  await page.click('#pause');
  await page.click('#play-defense');
  await expect(page.locator('#tree-count')).toContainText('2 of');
  expect((await progress(page)).owned).toEqual(bought);
});

test('starting over on one device starts all of them over', async ({ page, other }) => {
  await start(page, { ram: 100, owned: ['servo1'], done: ['first'], score: 900 });
  const link = await createLink(page);
  await start(other, {}, link);
  await other.click('#join-yes');
  await expect(other.locator('#menu-score')).toHaveText('Best 900');
  await other.click('#open-options');
  await other.click('#reset');
  await expect(other.locator('#reset-text')).toContainText('on all your synced devices');
  await expect(other.locator('#reset-text span').last()).toBeVisible(); // That the others keep a backup.
  await Promise.all([other.waitForEvent('load'), other.click('#reset-yes')]);
  await loaded(other);
  await expect(other.locator('#menu-score')).toHaveText('Best 0');
  await earn(page, 50); // Too late: it was played before the erased progress was gone from here.
  await page.reload();
  await loaded(page);
  await expect(page.locator('#menu-score')).toHaveText('Best 0');
  expect(await progress(page)).toEqual({ ram: 0, owned: [] });
});

for (const upgrades of [44, 5]) test(`linked devices with ${upgrades} old upgrades make the fresh start one after the other, are told of it once, and lose nothing played since`, async ({ page, other }) => {
  await start(page, { ram: 100, owned: ['servo1'], done: ['first'], score: 900 });
  const link = await createLink(page);
  await start(other, { done: ['z-max'] }, link);
  await other.click('#join-yes');
  await expect(other.locator('#menu-score')).toHaveText('Best 900');
  // Both, and what the server has, as the first release left them.
  const id = db.sqlite.prepare('SELECT id FROM saves').get()!.id as string;
  // The device that is opened first had fallen behind, and learns of the upgrades from the server.
  const old = (device: Page) => device.evaluate(async ([key, upgrades]) => {
    const { clean, keysOf, seal } = await import(/* @vite-ignore */ String('/src/save.ts'));
    window.stop();
    const l = JSON.parse(localStorage['wafer-games.sync-3']);
    localStorage['wafer-games.sync'] = JSON.stringify({ ...l, era: 2, since: 0 });
    localStorage['wafer-games.progress'] = JSON.stringify({ ram: 100, owned: ['servo1'] });
    localStorage['wafer-games.achievements'] = localStorage['wafer-games.achievements-2'];
    sessionStorage.old = '1';
    return seal(await keysOf(key), clean({ era: 2, since: 0, devices: { dold: [108, 5] }, owned: Array.from({ length: upgrades }, (_, i) => `u${i}`), done: ['first', 'z-max'], score: 900 })) as Promise<string>;
  }, [link.slice(-22), upgrades] as const);
  const forget = (device: Page) => device.addInitScript(() => { if (sessionStorage.old === '1') { sessionStorage.old = '2'; for (const key of Object.keys(localStorage)) if (/-[23]$/.test(key) || key.endsWith('fresh-start')) localStorage.removeItem(key); } });
  const data = await old(page);
  await old(other);
  db.sqlite.prepare('UPDATE saves SET data = ?, version = version + 1 WHERE id = ?').run(data, id);
  for (const device of [page, other]) await forget(device);
  const dialog = '#fresh', note = '#fresh-note', done = upgrades === 44 ? ['cog', 'early', 'z-max'] : ['z-max'];
  // Without the server a device cannot know whether another one has told it already.
  for (const device of [page, other]) allowRefusals(device);
  broken = 500;
  await page.reload();
  await loaded(page);
  await expect.poll(() => requests.at(-1)?.status).toBe(500);
  for (const what of [dialog, note]) await expect(page.locator(what)).toBeHidden();
  broken = 0;
  await page.reload();
  await loaded(page);
  if (upgrades === 44) {
    await expect(page.locator('#fresh-award')).toHaveText('Congratz! You just scored the Cog of the Month Award for beating 80% of the upgrades of the first release.');
    await page.click('#fresh-close');
  } else await expect(page.locator(note)).toBeVisible();
  expect(await progress(page)).toEqual({ ram: 0, owned: [] });
  await earn(page, 27);
  await hide(page, true);
  // Not the number of requests, as the sync that began when the dialog was closed may still be under way.
  await expect.poll(() => savedRam(link)).toBe(27);
  await other.reload();
  await loaded(other);
  await expect.poll(async () => (await progress(other)).ram).toBe(27);
  await expect(other.locator('#menu-score')).toHaveText('Best 0');
  await expect.poll(() => other.evaluate(() => localStorage['wafer-games.fresh-start'])).toBe('done');
  for (const what of [dialog, note]) await expect(other.locator(what)).toBeHidden();
  for (const device of [page, other]) {
    await device.reload();
    await loaded(device);
    await device.waitForTimeout(500);
    for (const what of [dialog, note]) await expect(device.locator(what)).toBeHidden();
  }
  for (const device of [page, other]) expect(await device.evaluate(() => JSON.parse(localStorage['wafer-games.achievements-2']).done.sort())).toEqual(done);
});

test('a deleted link opens nothing, and the devices keep their progress', async ({ page, other }) => {
  allowRefusals(other);
  await start(page, { ram: 100, owned: ['servo1'] });
  const link = await createLink(page);
  await start(other, {}, link);
  await other.click('#join-yes');
  await page.click('#open-options');
  await page.click('#sync-delete');
  await page.click('#sync-keep');
  await page.click('#sync-delete');
  await page.click('#sync-erase');
  await expect(page.locator('#sync-status')).toContainText('The link is deleted');
  await expect(page.locator('#sync-on')).toBeVisible();
  await other.reload();
  await loaded(other);
  await other.click('#open-options');
  await expect(other.locator('#sync-status')).toContainText('was deleted');
  await expect(other.locator('#sync-on')).toBeVisible();
  expect((await progress(other)).ram).toBe(100);
  await other.click('#options-close');
  await other.evaluate((hash) => { location.hash = hash; }, link.slice(1));
  await expect(other.locator('#join-title')).toHaveText('No save here');
  await expect(other.locator('#join-yes')).toBeHidden();
  await other.keyboard.press('Escape');
  await expect(other.locator('#menu')).toBeVisible();
});

test('a link can be turned down, and a device can stop syncing and join again without gaining anything', async ({ page, other }) => {
  await start(page, { ram: 100, owned: ['servo1'], bonks: 7 });
  const link = await createLink(page);
  await start(other, { ram: 3 }, link);
  await other.click('#join-no');
  expect((await progress(other)).ram).toBe(3);
  await other.click('#open-options');
  await expect(other.locator('#sync-on')).toBeVisible();
  await other.click('#options-close');
  for (let i = 0; i < 3; i++) {
    await other.evaluate((hash) => { location.hash = hash; }, link.slice(1));
    await other.click('#join-yes');
    expect((await progress(other)).ram).toBe(100);
    expect(await bonks(other)).toBe(7);
    await other.click('#open-options');
    await expect(other.locator('#sync-status')).toHaveText('Synced.');
    await other.click('#sync-leave');
    await expect(other.locator('#sync-on')).toBeVisible();
    await other.click('#options-close');
  }
});

test('what was changed last still reaches the others when a device stops syncing, which takes nothing over any more', async ({ page, other }) => {
  await start(page, { ram: 100 });
  const link = await createLink(page);
  await start(other, {}, link);
  await other.click('#join-yes');
  await other.click('#open-options');
  await expect(other.locator('#sync-status')).toHaveText('Synced.');
  allowRefusals(other); // 409, as this device has not seen what the other one is about to store.
  await earn(page, 7);
  await hide(page, true);
  await expect.poll(() => savedRam(link)).toBe(107);
  await earn(other, 20);
  await other.fill('#volume', '40');
  await other.click('#sync-leave');
  await expect(other.locator('#sync-status')).toHaveText('This device no longer syncs. The link still works on the others.');
  expect((await progress(other)).ram).toBe(120);
  expect(await savedRam(link)).toBe(127);
  await page.reload();
  await loaded(page);
  await expect.poll(async () => (await progress(page)).ram).toBe(127);
  expect(await page.evaluate(() => JSON.parse(localStorage['wafer-games.options']).volume)).toBe(0.4);

  // A server in trouble keeps nobody from leaving, but they are told.
  allowRefusals(page);
  broken = 502;
  await earn(page, 1);
  await page.click('#open-options');
  await page.click('#sync-leave');
  await expect(page.locator('#sync-status')).toContainText('What you changed last could not be sent');
  await expect(page.locator('#sync-on')).toBeVisible();
  expect((await progress(page)).ram).toBe(128);
});

test('without a server the game goes on, and what was reached follows later', async ({ page }) => {
  allowRefusals(page);
  broken = 502;
  await start(page, { ram: 100, owned: ['servo1'] });
  await page.click('#open-options');
  await page.click('#sync-on');
  await expect(page.locator('#sync-status')).toContainText('could not be created');
  await expect(page.locator('#sync-on')).toBeEnabled();
  broken = 429;
  await page.click('#sync-on');
  await expect(page.locator('#sync-status')).toContainText('Too many players');
  broken = 0;
  await page.click('#options-close');
  await createLink(page);
  broken = 502;
  await earn(page, 10);
  await page.reload();
  await loaded(page);
  await page.click('#open-options');
  await expect(page.locator('#sync-status')).toContainText('Not synced yet');
  expect((await progress(page)).ram).toBe(110);
  broken = 0;
  await hide(page, true);
  await expect(page.locator('#sync-status')).toHaveText('Synced.');
  expect(requests.at(-1)!.method).toBe('PUT');
});

test('what is earned while a sync is under way is stored right after it', async ({ page }) => {
  allowRefusals(page);
  await start(page, { ram: 100 });
  const link = await createLink(page);
  await earn(page, 5);
  let before = requests.length, release = hold();
  await hide(page, true);
  await expect.poll(() => requests.length).toBe(before + 1);
  await earn(page, 27);
  // Asked for several times, but one sync is enough.
  for (let i = 0; i < 3; i++) await hide(page, true);
  release();
  await expect.poll(() => savedRam(link)).toBe(132);
  await page.waitForTimeout(500);
  expect(requests).toHaveLength(before + 2);

  // A server in trouble is asked once more, and not again and again.
  broken = 500;
  await earn(page, 1);
  before = requests.length;
  release = hold();
  await hide(page, true);
  await expect.poll(() => requests.length).toBe(before + 1);
  for (let i = 0; i < 3; i++) await hide(page, true);
  release();
  await expect.poll(() => requests.length).toBe(before + 2);
  await page.waitForTimeout(500);
  expect(requests).toHaveLength(before + 2);
});

test('the hint about the sync shows on the first returning visit of each day', async ({ page }) => {
  const hint = page.locator('#sync-hint');
  await connect(page);
  await page.clock.setFixedTime(new Date(2026, 11, 24, 9));
  await page.goto('/');
  await loaded(page);
  await expect(hint).toBeHidden(); // The very first visit.
  const visit = async (day: number, hour: number, shown: boolean) => {
    await page.clock.setFixedTime(new Date(2026, 11, day, hour));
    await page.reload();
    await loaded(page);
    await expect(hint, `on day ${day} at ${hour}`).toBeVisible({ visible: shown });
  };
  await visit(24, 10, true); // Not answered.
  await visit(24, 11, false);
  await visit(24, 23, false);
  await visit(25, 0, true);
  await page.click('#sync-hint-close');
  await expect(hint).toBeHidden();
  await visit(25, 12, false);
  await visit(27, 8, true);
  await page.click('#sync-hint-show');
  await expect(hint).toBeHidden();
  await expect(page.locator('#sync-on')).toBeFocused();
  await expect(page.locator('#sync-on')).toBeInViewport();
  await page.click('#options-close');
  await expect(hint).toBeHidden();
});

test('who played before there was a hint gets it at once, and starting a mode ends it', async ({ page }) => {
  await start(page, { score: 900 });
  await expect(page.locator('#sync-hint')).toBeVisible();
  await page.click('#play-practice');
  await page.click('#pause');
  await expect(page.locator('#menu')).toBeVisible();
  await expect(page.locator('#sync-hint')).toBeHidden();
});

test('the hint about the sync leaves alone who hides the tips, has a link or is opening one', async ({ page, other }) => {
  await page.addInitScript(() => { localStorage['wafer-games.options'] ??= '{"hideTips":true}'; });
  await start(page, { ram: 5 });
  await expect(page.locator('#sync-hint')).toBeHidden();
  const link = await createLink(page);
  await page.click('#open-options');
  await page.uncheck('#hide-tips');
  await page.reload();
  await loaded(page);
  await expect(page.locator('#sync-hint')).toBeHidden();
  await start(other, { ram: 3 }, link);
  await expect(other.locator('#join')).toBeVisible();
  await expect(other.locator('#sync-hint')).toBeHidden();
});

test('the name, the link and the question fit a small phone', async ({ page, other }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await atSite(page, { shattered: 888_888, bonked: 888_888 }); // The counters are on the menu too.
  await page.addInitScript(() => { localStorage['wafer-games.options'] ??= JSON.stringify({ name: 'W'.repeat(16) }); });
  await start(page, { ram: 99_000, owned: ['servo1'], score: 148_200, metres: 161.4 });
  const sideways = (device: Page, id: string) => device.evaluate((id) => { const e = document.getElementById(id)!; return e.scrollWidth - e.clientWidth; }, id);
  expect(await sideways(page, 'menu')).toBe(0);
  const link = await createLink(page);
  await page.click('#open-options');
  expect(await sideways(page, 'options')).toBe(0);
  await page.click('#sync-delete');
  expect(await sideways(page, 'options')).toBe(0);
  await page.click('#options-close');
  // The whole menu still shows without scrolling on the larger screens.
  for (const [width, height] of [[1280, 720], [390, 844]]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => { const m = document.getElementById('menu')!; return m.scrollHeight - m.clientHeight; }), `${width}`).toBe(0);
  }
  await other.setViewportSize({ width: 360, height: 640 });
  await start(other, { score: 148_200, metres: 161.4 }, link);
  await expect(other.locator('#join')).toBeVisible();
  expect(await sideways(other, 'join')).toBe(0);
});

test('the question about a link, with the warning, can be read and answered on every phone', async ({ page, other }) => {
  await page.addInitScript(() => { localStorage['wafer-games.options'] ??= JSON.stringify({ name: 'W'.repeat(16) }); });
  await start(page, { ram: 99_000, owned: ['servo1'], score: 1_148_200, metres: 161.4 });
  const link = await createLink(page);
  await other.addInitScript(() => { localStorage['wafer-games.options'] ??= JSON.stringify({ name: 'M'.repeat(16) }); });
  await start(other, { ram: 99_000, score: 148_200, metres: 161.4 });
  for (const [width, height] of [[390, 844], [360, 640], [320, 568]]) {
    await other.setViewportSize({ width, height });
    await other.evaluate((hash) => { location.hash = hash; }, link.slice(1));
    await expect(other.locator('#join-own')).toContainText('only if this is your own link');
    for (const id of ['#join-own', '#join-yes', '#join-no']) await expect(other.locator(id), `${id} at ${width}`).toBeInViewport({ ratio: 0.95 });
    expect(await other.evaluate(() => { const d = document.getElementById('join')!; return d.scrollWidth - d.clientWidth; }), `${width}`).toBe(0);
    await other.click('#join-no');
  }
  broken = 500;
  allowRefusals(other);
  await other.evaluate((hash) => { location.hash = hash; }, link.slice(1));
  await expect(other.locator('#join-title')).toHaveText('Not loaded');
  await expect(other.locator('#join-own')).toBeHidden();
});

test('without a share sheet the link can only be copied, and goes into no other address', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).opened = [];
    window.open = (url) => { (window as any).opened.push(String(url)); return null; };
    Object.defineProperty(navigator, 'share', { value: async () => {} }); // Computers have a sheet too, which is not used.
  });
  await start(page);
  const link = await createLink(page);
  await page.click('#open-options');
  const buttons = page.locator('#sync-share button');
  await expect(buttons).toHaveCount(1);
  await expect(buttons).toHaveText(/Copy link|Copied/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(buttons.locator('b')).toBeInViewport({ ratio: 1 }); // Its name shows on small screens too.
  await page.click('#options-close');
  await page.locator('#menu-share').getByRole('button', { name: 'WhatsApp' }).click();
  const opened = await page.evaluate(() => (window as any).opened as string[]);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatch(/^https:\/\/wa\.me\/\?text=Zombies.*pages\.dev%2F$/);
  expect(opened[0]).not.toContain(link.slice(-22));
});

test('the link goes to the share sheet on a phone, and is never counted as sharing the game', async ({ page }) => {
  await page.addInitScript(() => {
    const media = window.matchMedia.bind(window);
    window.matchMedia = (q) => (q === '(pointer: coarse)' ? { matches: true } as MediaQueryList : media(q));
    Object.defineProperty(navigator, 'share', { value: async (what: { text: string }) => { (window as any).shared = what.text; } });
  });
  await atSite(page);
  const events: string[] = [];
  await page.route('**/api/diagnostics', (route) => {
    events.push(route.request().postData()!);
    return route.fulfill({ status: 204 });
  });
  await start(page);
  await page.click('#open-options');
  await page.fill('#name', 'Dana');
  await page.click('#sync-on');
  await page.locator('#sync-share').getByRole('button', { name: 'WhatsApp' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).shared)).toMatch(/#sync=[\w-]{22}$/);
  await page.locator('#sync-share').getByRole('button', { name: 'Copy link' }).click();
  await expect(page.locator('#sync-share')).toContainText('Copied');
  await page.click('#options-close');
  await page.click('#play-practice');
  await expect.poll(() => events.join()).toContain('"play"');
  expect(events.join()).not.toMatch(/share|sync=|Dana/);
});

test('high scores and finished runs reach the other device, once, and starting over erases them there too', async ({ page, other }) => {
  const lists = (page: Page) => page.evaluate(() => JSON.parse(localStorage['wafer-games.scores-2'] ?? '{}'));
  const run = (at: number, score: number) => ({ at, score, wave: 5, kills: 30, ram: 90, upgrades: 2 });
  // More runs than a save holds. The newest are also the best, so only 14 of them go along with the two of the other device.
  const old = Array.from({ length: 40 }, (_, i) => run(1000 + i, 1 + i));
  await start(page, { ram: 100, score: 40, metres: 20, scores: { runs: old, throws: [{ at: 7, value: 20 }], streaks: [{ at: 8, value: 4 }] } });
  const link = await createLink(page);
  await start(other, { ram: 20, score: 900, metres: 31.5, scores: { runs: [run(5000, 700)], throws: [{ at: 9, value: 31.5 }] } }, link); // The best is from before the lists.
  await other.click('#join-yes');
  await expect.poll(async () => (await lists(other)).runs.length).toBe(16);
  await expect.poll(stored).toBe(2);

  await page.reload();
  await loaded(page);
  await expect(page.locator('#menu-score')).toHaveText('Best 900');
  const all = await lists(page);
  expect(all.runs.map((r: { at: number }) => r.at)).toEqual([0, ...old.map((r) => r.at), 5000]); // It keeps all of its own.
  expect(all.throws).toEqual([{ at: 9, value: 31.5 }, { at: 7, value: 20 }]);
  expect((await lists(other)).streaks).toEqual([{ at: 8, value: 4 }]);
  await page.click('#open-scores');
  await expect(page.locator('#scores-best table').first().locator('tbody tr').nth(0)).toHaveText('1900–Earlier');
  await page.click('#tab-runs');
  await expect(page.locator('#scores-runs')).toContainText('41 finished runs');
  await page.click('#scores-close');

  await page.click('#open-options');
  await page.click('#reset');
  await Promise.all([page.waitForEvent('load'), page.click('#reset-yes')]);
  await loaded(page);
  await expect.poll(stored).toBe(3);
  await hide(other, true);
  await hide(other, false);
  await expect(other.locator('#menu-score')).toHaveText('Best 0');
  expect(await lists(other)).toEqual({ runs: [], throws: [], streaks: [] });
});

/* ---------- Technology nodes ---------- */

const node = (page: Page) => page.evaluate(async () => {
  const { progress, nodesKnown } = await import('/src/progress.ts' as string);
  const { node, again, ram, bought, wave } = progress;
  return { node, again, ram, bought: [...bought].sort(), wave, known: nodesKnown(), port: progress.best('port') } as Record<string, unknown>;
});
const shrink = (page: Page) => page.evaluate(() => (window as any).game.progress.shrink() as boolean);

test('moving to the next node, and back to the first, goes to the other device with all records, and nothing of before comes back', async ({ page, other }) => {
  allowRefusals(page);
  allowRefusals(other);
  const run = (at: number, score: number) => ({ at, score, wave: 9, kills: 30, ram: 90, upgrades: 2 });
  await start(page, { ram: 300, owned: ['servo1', 'port1', 'port2'], done: ['first'], bonks: 40, score: 900, metres: 20, scores: { runs: [run(1, 900)], throws: [], streaks: [] } });
  await page.evaluate(() => (window as any).game.progress.reach(31));
  const link = await createLink(page);
  await start(other, {}, link);
  await other.click('#join-yes');
  await synced(other);
  expect(await node(other)).toMatchObject({ node: 0, again: false, ram: 300, wave: 31, known: true });

  // The other one plays on without a connection, in a run, while the player moves on here.
  broken = 500;
  await earn(other, 70);
  await other.evaluate(() => { const { scores } = (window as any).game; scores.addRun({ score: 5000, wave: 33, kills: 9, ram: 70, upgrades: 3 }); });
  broken = 0;
  expect(await shrink(page)).toBe(true);
  await earn(page, 4);
  await hide(page, true);
  await expect.poll(() => savedRam(link)).toBe(4);
  await other.reload();
  await loaded(other);
  await synced(other);
  const there = { node: 1, again: true, ram: 4, bought: ['port1'], wave: 0, known: true, port: 2 };
  await expect.poll(() => node(other)).toEqual(there);
  await page.reload();
  await loaded(page);
  await synced(page);
  expect(await node(page)).toEqual(there);
  for (const device of [page, other]) {
    expect((await saved(device)).runs.map((r: { score: number }) => r.score).sort()).toEqual([5000, 900]);
    expect(await bonks(device)).toBe(40);
  }
  expect(await savedRam(link)).toBe(4);

  // Back from the other one.
  await other.evaluate(() => (window as any).game.progress.restart());
  await earn(other, 6);
  await synced(other);
  await hide(other, true);
  await expect.poll(() => savedRam(link)).toBe(6);
  await earn(page, 90); // Too late.
  await page.reload();
  await loaded(page);
  await synced(page);
  for (const device of [page, other]) expect(await node(device)).toEqual({ node: 0, again: true, ram: 6, bought: [], wave: 0, known: true, port: 2 });

  // Only starting over ends all of it.
  await startOver(page);
  await synced(page);
  await other.reload();
  await loaded(other);
  await synced(other);
  for (const device of [page, other]) expect(await node(device)).toEqual({ node: 0, again: false, ram: 0, bought: [], wave: 0, known: false, port: 0 });
});

test('when one device moves to the next node by its button, the other one shows it, and tells that it will', async ({ page, other }) => {
  const told = (page: Page) => page.addInitScript(() => { localStorage['wafer-games.night-told'] = '1'; });
  await told(page);
  await told(other);
  await start(page, { ram: 300, owned: ['servo1', 'port1'] });
  await page.evaluate(() => (window as any).game.progress.reach(31));
  const link = await createLink(page);
  await start(other, {});
  await join(other, link);
  await other.click('#play-defense');
  await expect(other.locator('#shrink-open')).toBeVisible();
  await page.click('#play-defense');
  await page.click('#shrink-open', { force: true }); // It pulses, and Playwright would wait for it to stand still.
  await expect(page.locator('#move-synced')).toBeVisible();
  await page.click('#move-yes');
  await expect.poll(() => savedRam(link)).toBe(0); // At once, not only when the page is left.
  await hide(other, true);
  await hide(other, false);
  await expect(other.locator('#tree')).toHaveAttribute('data-node', '1');
  await expect(other.locator('#shrink-open')).toBeHidden();
  await expect(other.locator('#shrink')).toHaveCount(0); // The show is for whoever pressed the button.

  // And back, from the other one.
  await other.click('#pause');
  await other.click('#open-options');
  await other.click('#back');
  await expect(other.locator('#back-synced')).toBeVisible();
  await other.click('#back-yes');
  await expect(other.locator('#sync-status')).toHaveText('Synced.');
  await page.keyboard.press('Escape'); // Skips the animation, if it still runs.
  await expect(page.locator('#shrink')).toHaveCount(0);
  await hide(page, true);
  await hide(page, false);
  await expect.poll(() => node(page)).toMatchObject({ node: 0, again: true, ram: 0 });
});

test('what a device keeps for the World board stays when the player leaves a node on another one, and goes when the player starts over there', async ({ page, other }) => {
  allowRefusals(page);
  await start(page, { ram: 300, owned: ['servo1', 'port1'] });
  await page.evaluate(() => (window as any).game.progress.reach(31));
  const link = await createLink(page);
  await start(other, {});
  await join(other, link);
  const receipts = () => other.evaluate(() => Object.keys(JSON.parse(localStorage['wafer-games.board-own']).receipts));
  await other.evaluate(async () => {
    const key = 'k'.repeat(22);
    localStorage['wafer-games.board-own'] = JSON.stringify({ key, joined: false, receipts: { olympics: [{ receipt: 'x', entry: [60.5], at: Date.now(), unproven: false }] }, waiting: {}, handed: true });
  });
  /** Lets the other device hear of what was done here. */
  const told = async (what: Record<string, unknown>) => {
    await hide(page, true);
    await hide(page, false);
    await synced(page);
    await expect.poll(async () => { await hide(other, false); return node(other); }).toMatchObject(what);
  };
  expect(await shrink(page)).toBe(true);
  await told({ node: 1 });
  expect(await receipts()).toEqual(['olympics']);
  await page.evaluate(() => (window as any).game.progress.restart());
  await told({ node: 0, again: true });
  expect(await receipts()).toEqual(['olympics']);
  await startOver(page);
  await told({ node: 0, again: false });
  expect(await receipts()).toEqual([]);
});

test('a device that joins a link on another node adds its records and its best robot, not its RAM', async ({ page, other }) => {
  await start(page, { ram: 300, owned: ['servo1', 'port1'], metres: 20 });
  await page.evaluate(() => { const { progress } = (window as any).game; progress.reach(31); progress.shrink(); progress.earn(8); });
  const link = await createLink(page);
  await start(other, { ram: 5000, owned: ['servo1', 'port1', 'port2', 'port3'], metres: 41.5, scores: { runs: [], throws: [{ at: 9, value: 41.5 }], streaks: [] } });
  const before = await saved(other);
  await join(other, link);
  expect(await node(other)).toMatchObject({ node: 1, ram: 8, bought: ['port1'], port: 3 });
  await expect(other.locator('#menu-far')).toHaveText('Best 41.5 m');
  expect(await savedRam(link)).toBe(8);
  // It has not lost what it had.
  await goBack(other);
  expect(await saved(other)).toEqual(before);

  // The other way round, the later node is the one that stays.
  await page.click('#open-options');
  await page.click('#sync-leave');
  await expect(page.locator('#sync-status')).toContainText('no longer syncs');
  await page.click('#options-close');
  const first = await createLink(other);
  await join(page, first);
  expect(await node(page)).toMatchObject({ node: 1, ram: 8, bought: ['port1'], port: 3 });
  await expect.poll(() => savedRam(first)).toBe(8);
  await other.reload();
  await loaded(other);
  await synced(other);
  expect(await node(other)).toMatchObject({ node: 1, ram: 8, bought: ['port1'], port: 3 });
});

/* ---------- The backup ---------- */

/** All that was reached on a device, as it is saved. */
const saved = (page: Page) => page.evaluate(() => {
  const read = (key: string) => JSON.parse(localStorage[`wafer-games.${key}`] ?? 'null');
  const { ram, owned, stock } = read('progress-3'), { done, bonks } = read('achievements-2'), { runs, throws, streaks } = read('scores-2') ?? {};
  return { ram, owned: owned.sort(), stock, done: done.sort(), bonks, runs: runs ?? [], throws: throws ?? [], streaks: streaks ?? [], records: ['best-score-2', 'best', 'best-streak'].map((key) => Number(localStorage[`wafer-games.${key}`] ?? 0)) };
});
const backup = (page: Page) => page.evaluate(() => (localStorage['wafer-games.backup'] ?? null) as string | null);
/** Waits until the options say so. */
async function synced(page: Page) {
  await page.click('#open-options');
  await expect(page.locator('#sync-status')).toHaveText('Synced.');
  await page.click('#options-close');
}
async function join(page: Page, link: string) {
  await page.evaluate((hash) => { location.hash = hash; }, link.slice(1));
  await page.click('#join-yes');
  await synced(page);
}
/** Goes up whenever the player starts over. */
const era = (page: Page) => page.evaluate(() => JSON.parse(localStorage['wafer-games.sync-3']).era as number);
/** Presses the button in the options, and confirms. */
async function goBack(page: Page) {
  await page.click('#open-options');
  await page.click('#sync-back');
  await page.click('#sync-back-yes');
  await expect(page.locator('#sync-status')).toContainText('does not sync');
  await expect(page.locator('#sync-back')).toBeHidden();
  await expect(page.locator('#sync-on')).toBeVisible();
  await page.click('#options-close');
}
/** Starts over in the options. */
async function startOver(page: Page) {
  await page.click('#open-options');
  await page.click('#reset');
  await Promise.all([page.waitForEvent('load'), page.click('#reset-yes')]);
  await loaded(page);
}

test('a device can go back to what it had before it joined a link, and joining again gains nothing', async ({ page, other }) => {
  await start(page, { ram: 100, owned: ['servo1', 'port1'], done: ['first'], bonks: 40, score: 900, metres: 20 });
  const link = await createLink(page);
  // More runs than a save holds.
  const runs = Array.from({ length: 40 }, (_, i) => ({ at: 1000 + i, score: 1 + i, wave: 5, kills: 30, ram: 90, upgrades: 2 }));
  await start(other, { ram: 20, owned: ['servo1', 'laser1'], done: ['edge'], bonks: 5, score: 40, metres: 41.5, scores: { runs, throws: [{ at: 9, value: 41.5 }], streaks: [{ at: 8, value: 4 }] } });
  await other.click('#open-options');
  await expect(other.locator('#sync-backup')).toBeHidden();
  await other.fill('#name', 'Dana');
  await other.press('#name', 'Enter');
  await other.click('#options-close');
  const before = await saved(other);
  await other.evaluate((hash) => { location.hash = hash; }, link.slice(1));
  await other.click('#join-no');
  expect(await backup(other)).toBeNull();

  for (let i = 0; i < 3; i++) {
    await join(other, link);
    const { ram, bonks, records } = await saved(other);
    expect({ ram, bonks, records }).toEqual({ ram: 36, bonks: 40, records: [900, 41.5, 0] }); // 132 GB earned, less three upgrades.
    expect(await savedRam(link)).toBe(132);
    // Neither the options nor a key.
    const board = await other.evaluate(() => JSON.parse(localStorage['wafer-games.options']).board as string);
    for (const secret of ['Dana', link.slice(-22), board]) expect(await backup(other)).not.toContain(secret);
    await other.click('#open-options');
    await other.click('#sync-back');
    await expect(other.locator('#sync-back-text')).toContainText('(RAM 92 GB, upgrades 2, achievements 3)');
    await expect(other.locator('#sync-back-text')).toContainText('(RAM 132 GB, upgrades 3, achievements 3), and this device stops syncing.');
    await other.click('#sync-back-no');
    await expect(other.locator('#sync-back-sure')).toBeHidden();
    await other.click('#options-close');
    await goBack(other);
    expect(await saved(other)).toEqual(before);
    expect(await backup(other)).toBeNull();
    await expect(other.locator('#menu-score')).toHaveText('Best 40');
  }
  await other.reload();
  await loaded(other);
  expect(await saved(other)).toEqual(before);
  // The others go on with the link.
  await page.reload();
  await loaded(page);
  expect((await progress(page)).owned).toEqual(['laser1', 'port1', 'servo1']);
});

test('when the player starts over on another device, this one can go back, and a poorer state does not replace the backup', async ({ page, other }) => {
  allowRefusals(page);
  allowRefusals(other);
  await start(page, { ram: 100, owned: ['servo1'], done: ['first'], bonks: 7, score: 900, metres: 41.5 });
  const link = await createLink(page), before = await saved(page);
  await start(other, { ram: 3 });
  await join(other, link);
  expect(await backup(other)).not.toBeNull();
  await startOver(other);
  expect(await backup(other)).toBeNull(); // Erased here, not on the other device.
  await page.reload();
  await loaded(page);
  await expect(page.locator('#menu-score')).toHaveText('Best 0');
  const kept = await backup(page);
  expect(kept).not.toBeNull();

  // Neither a sync, nor starting over again with nothing or little reached since, changes it.
  for (const gb of [0, 5]) {
    await earn(page, gb);
    await hide(page, true);
    await expect.poll(() => savedRam(link)).toBe(gb);
    await startOver(other);
    await synced(other);
    await hide(page, false);
    await expect.poll(() => era(page)).toBe(await era(other));
    expect((await progress(page)).ram).toBe(0);
    expect(await backup(page)).toBe(kept);
  }
  await goBack(page);
  expect(await saved(page)).toEqual({ ...before, throws: [{ at: 0, value: 41.5 }], runs: [{ at: 0, score: 900, wave: 0, kills: 0, ram: 0, upgrades: 0 }], streaks: [] });
  await page.reload();
  await loaded(page);
  expect((await progress(page)).ram).toBe(100);
  await other.reload();
  await loaded(other);
  expect((await progress(other)).ram).toBe(0);
  expect(await backup(other)).toBeNull();
});

test('of what was there before two links, or before starting over, the richer one is kept', async ({ page, other }) => {
  allowRefusals(other);
  await start(page, { ram: 100, owned: ['servo1'] });
  const first = await createLink(page);
  await page.click('#open-options');
  await page.click('#sync-leave');
  await page.click('#options-close');
  const second = await createLink(page);
  await start(other, { ram: 20 });
  const ram = async () => JSON.parse((await backup(other))!).save.devices.dhere[0];
  await join(other, first);
  expect(await ram()).toBe(20);
  await earn(other, 500);
  await join(other, second);
  expect(await ram()).toBe(608); // All that there was with the first link, 108 GB of it from the first device.
  await earn(other, 50);
  await startOver(page);
  await synced(page);
  await hide(other, true);
  await hide(other, false);
  await expect.poll(async () => (await progress(other)).ram).toBe(0);
  expect(await ram()).toBe(658);
});

test('going back ends the run that is paused, and a cheat gets into neither the backup nor the progress', async ({ page, other }) => {
  await start(page, { ram: 100, owned: ['servo1'] });
  const link = await createLink(page);
  await other.addInitScript(() => { localStorage['wafer-games.cheat'] ??= 'upgrades'; });
  await start(other, { ram: 20, owned: ['port1'] });
  const before = await saved(other);
  await join(other, link);
  await other.click('#play-defense');
  await other.click('#run');
  await expect.poll(async () => (await state(other)).phase).toBe('ready');
  await other.click('#pause');
  await expect(other.locator('#resume')).toBeVisible();
  await goBack(other);
  await expect(other.locator('#resume')).toBeHidden();
  await expect(other.locator('#menu')).toBeVisible();
  expect(await saved(other)).toEqual(before);
  await other.click('#open-options');
  await other.click('#cheat-off');
  await other.click('#options-close');
  expect(await progress(other)).toEqual({ ram: 20, owned: ['port1'] });
  await other.click('#play-defense');
  await expect(other.locator('#tree-count')).toContainText('1 of');
});

test('who starts over or deletes everything has no backup left, whatever another tab still knows', async ({ page, other }) => {
  allowRefusals(other); // The other tab is loaded again too, and both sync at the same time.
  await start(page, { ram: 100, owned: ['servo1'] });
  const link = await createLink(page);
  await start(other, { ram: 20 });
  await join(other, link);
  const tab = await other.context().newPage();
  await connect(tab);
  await tab.goto('/');
  await loaded(tab);
  expect((await progress(tab)).ram).toBe(100);
  await startOver(other);
  await synced(other);
  await hide(tab, true);
  await hide(tab, false);
  await expect.poll(async () => (await progress(tab)).ram).toBe(0);
  expect(await backup(other)).toBeNull();
  await tab.close();

  await page.reload();
  await loaded(page);
  await expect.poll(() => backup(page)).not.toBeNull();
  await page.click('#open-options');
  await page.click('#erase');
  await Promise.all([page.waitForEvent('load'), page.click('#erase-yes')]);
  await loaded(page);
  expect(await backup(page)).toBeNull();
  await page.click('#open-options');
  await expect(page.locator('#sync-backup')).toBeHidden();
});

test('another tab does not bring back a link that was left', async ({ page, other }) => {
  await start(page, { ram: 100, owned: ['servo1'] });
  const link = await createLink(page);
  await start(other, { ram: 20 });
  await join(other, link);
  const tab = await other.context().newPage();
  await connect(tab);
  await tab.goto('/');
  await loaded(tab);
  await synced(tab);
  await goBack(other);
  await expect(tab.locator('#sync-off')).not.toHaveAttribute('hidden');
  const before = requests.length;
  await hide(tab, true);
  await hide(tab, false);
  await tab.waitForTimeout(300);
  expect(requests).toHaveLength(before);
  await tab.close();
  await other.reload();
  await loaded(other);
  expect(await progress(other)).toEqual({ ram: 20, owned: [] });
  await other.click('#open-options');
  await expect(other.locator('#sync-on')).toBeVisible();
});

test('a damaged backup counts as none, and one that cannot be stored stops nothing', async ({ page, other }) => {
  await start(page, { ram: 100, owned: ['servo1'] });
  const link = await createLink(page);
  await start(other, { ram: 20 });
  for (const damaged of ['{', 'null', '7', '[]', '{"at":1}', '{"at":1,"save":7}', '{"at":"x","save":{"done":["first"]}}', '{"at":1e99,"save":{"done":["first"]}}']) {
    await other.evaluate((s) => { localStorage['wafer-games.backup'] = s; }, damaged);
    await other.reload();
    await loaded(other);
    await other.click('#open-options');
    await expect(other.locator('#sync-on'), damaged).toBeVisible();
    await expect(other.locator('#sync-backup'), damaged).toBeHidden();
    await other.click('#options-close');
  }
  await other.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) { if (key.endsWith('backup')) throw new DOMException('', 'QuotaExceededError'); set.call(this, key, value); };
  });
  await join(other, link);
  expect((await progress(other)).ram).toBe(100);
  await other.reload();
  await loaded(other);
  await other.click('#open-options');
  await other.click('#sync-leave');
  await other.click('#options-close');
  await join(other, link);
  expect(JSON.parse((await backup(other))!).save.devices.dhere[0]).toBe(108);
});

/* ---------- Two tabs on one device ---------- */

/** Opens the game in another tab of this device. */
async function another(page: Page) {
  const tab = await page.context().newPage();
  for (const p of [page, tab]) allowRefusals(p); // One is faster than the other, which is answered with 409.
  await connect(tab);
  await tab.goto('/');
  await loaded(tab);
  return tab;
}
/** Has the tabs sync at the same time, and more than once. */
async function level(...tabs: Page[]) {
  for (const hidden of [true, false, true, false]) {
    await Promise.all(tabs.map((p) => hide(p, hidden)));
    for (const p of tabs) await expect(p.locator('#sync-status')).toHaveText('Synced.');
  }
}
const lifetime = (page: Page) => page.evaluate(() => (window as any).game.progress.lifetime as number);

test('what is earned in two tabs of a synced device is counted once', async ({ page, other }) => {
  allowRefusals(page);
  await start(page, { ram: 100, owned: ['servo1'], bonks: 40 });
  const link = await createLink(page);
  await start(other, { ram: 20, bonks: 5 });
  await join(other, link);
  const tab = await another(other);
  let all = 108;
  for (let i = 0; i < 3; i++) {
    for (const [p, gb] of [[other, 5], [tab, 7], [page, 3], [other, 2]] as const) {
      await earn(p, gb);
      all += gb;
      await expect.poll(() => lifetime(p)).toBeGreaterThanOrEqual(gb);
      if (p !== page) for (const q of [other, tab]) await expect.poll(() => lifetime(q)).toBe(await lifetime(p));
    }
    await level(page);
    await level(other, tab);
    await expect.poll(() => savedRam(link)).toBe(all);
    for (const p of [other, tab]) await expect.poll(() => lifetime(p)).toBe(all);
  }
  expect(await bonks(tab)).toBe(40);
  await level(page);
  for (const p of [page, other, tab]) {
    await p.reload();
    await loaded(p);
    await expect.poll(() => lifetime(p)).toBe(all);
  }
  expect(await savedRam(link)).toBe(all);
});

test('while one tab saves what it takes over, others see at any moment how much is from this device', async ({ page, other }) => {
  allowRefusals(page);
  await start(page, { ram: 100, owned: ['servo1'], bonks: 40 });
  const link = await createLink(page);
  await start(other, { ram: 20 });
  await join(other, link);
  const tab = await another(other);
  const bonk = (p: Page, times: number) => p.evaluate(async (times) => {
    const { countBonk } = await import('/src/achievements.ts' as string);
    for (let i = 0; i < times; i++) countBonk();
  }, times);
  await earn(other, 14); // Not synced yet.
  await bonk(other, 2);
  await earn(page, 3);
  await bonk(page, 5);
  await level(page);
  await expect.poll(() => savedRam(link)).toBe(111);
  // Each item gets to another tab on its own. Here it looks after each of them, as if only so much had arrived.
  const steps = await other.evaluate(async () => {
    const steps: Record<string, string | null>[] = [], names = () => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage[k]])), set = Storage.prototype.setItem;
    steps.push(names());
    Storage.prototype.setItem = function (key, value) { set.call(this, key, value); steps.push(names()); };
    document.dispatchEvent(new Event('visibilitychange'));
    const until = Date.now() + 10_000;
    while (Date.now() < until && JSON.parse(localStorage['wafer-games.progress-3']).ram !== 117) await new Promise((done) => setTimeout(done, 20));
    Storage.prototype.setItem = set;
    return steps;
  });
  await tab.close();
  expect(steps.length).toBeGreaterThan(3);
  const shares = await page.evaluate(async (steps) => {
    const [{ progress }, { achievements }, { total }] = await Promise.all(['progress', 'achievements', 'save'].map((name) => import(`/src/${name}.ts` as string)));
    return steps.map((step) => {
      Object.assign(localStorage, step);
      const { device, others } = JSON.parse(step['wafer-games.sync-3']!), [ram, bonks] = total(others);
      return [progress.share(device, ram), achievements.share(device, bonks)];
    });
  }, steps);
  expect(shares).toEqual(steps.map(() => [14, 2]));
});

test('a link that is opened or left in one tab counts in the others', async ({ page, other }) => {
  await start(page, { ram: 100, owned: ['servo1'] });
  const link = await createLink(page);
  await start(other, { ram: 20 });
  const tab = await another(other);
  await tab.click('#play-defense');
  await tab.click('#run');
  await expect.poll(async () => (await state(tab)).phase).toBe('ready');
  await join(other, link);
  await expect(tab.locator('#sync-off')).toHaveAttribute('hidden');
  expect((await state(tab)).phase).toBe('ready'); // The run goes on.
  await earn(tab, 6);
  await level(tab);
  await expect.poll(() => savedRam(link)).toBe(114);
  await expect.poll(() => lifetime(other)).toBe(114);
  await other.click('#open-options');
  await other.click('#sync-leave');
  await expect(tab.locator('#sync-off')).not.toHaveAttribute('hidden');
  const before = requests.length;
  await earn(tab, 1);
  for (const p of [other, tab]) { await hide(p, true); await hide(p, false); }
  await tab.waitForTimeout(300);
  expect(requests).toHaveLength(before);
  expect(await savedRam(link)).toBe(114);
  await expect.poll(() => lifetime(other)).toBe(115);
});

test('starting over with a link is not undone by another tab, here or on the other device', async ({ page, other }) => {
  allowRefusals(page);
  await start(page, { ram: 100, owned: ['servo1'], done: ['first'], bonks: 7, score: 900 });
  const link = await createLink(page);
  await start(other, { ram: 3 });
  await join(other, link);
  const tab = await another(other);
  await tab.click('#play-defense');
  await tab.click('#run');
  await earn(tab, 4);
  await startOver(other);
  await expect(tab.locator('#menu-score')).toHaveText('Best 0'); // It has been loaded again.
  await loaded(tab);
  await level(other, tab);
  await expect.poll(() => savedRam(link)).toBe(0);

  // Now on the first device, with both tabs of the second one open, and a run in one of them.
  await earn(tab, 50);
  await level(other, tab);
  await level(page);
  await expect.poll(() => lifetime(page)).toBe(50);
  await tab.click('#play-defense');
  await expect(tab.locator('#tree')).toBeVisible();
  await tab.click('#run');
  await expect.poll(async () => (await state(tab)).phase).toBe('ready');
  await startOver(page);
  await synced(page);
  await level(other);
  await expect.poll(() => lifetime(other)).toBe(0);
  await earn(tab, 2); // In the run that began before.
  await level(tab, other);
  for (const p of [other, tab]) await expect.poll(() => lifetime(p)).toBe(2);
  await expect.poll(() => savedRam(link)).toBe(2);
  expect(JSON.parse((await backup(other))!).save.devices.dhere[0]).toBe(50);
  expect(await era(tab)).toBe(await era(page));
});
