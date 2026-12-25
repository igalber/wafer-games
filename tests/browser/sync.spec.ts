import type { Page } from '@playwright/test';
import { onRequestDelete, onRequestPost, onRequestPut } from '../../functions/api/save';
import { SITE } from '../../functions/shared';
import { keysOf, total, unseal } from '../../src/save';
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
/** All RAM ever earned, as saved on the server. */
const savedRam = async (link: string) => total((await unseal(await keysOf(link.slice(-22)), db.sqlite.prepare('SELECT data FROM saves').get()!.data as string)).devices)[0];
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
  }, { 'progress-2': JSON.stringify({ ram, owned, stock: {} }), 'achievements-2': JSON.stringify({ done, bonks }), 'best-score-2': String(score), best: String(metres), ...(scores && { 'scores-2': JSON.stringify(scores) }) });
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
  await start(other, {}, link);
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
    const l = JSON.parse(localStorage['wafer-games.sync-2']);
    localStorage['wafer-games.sync'] = JSON.stringify({ ...l, era: 2, since: 0 });
    localStorage['wafer-games.progress'] = JSON.stringify({ ram: 100, owned: ['servo1'] });
    localStorage['wafer-games.achievements'] = localStorage['wafer-games.achievements-2'];
    sessionStorage.old = '1';
    return seal(await keysOf(key), clean({ era: 2, since: 0, devices: { dold: [108, 5] }, owned: Array.from({ length: upgrades }, (_, i) => `u${i}`), done: ['first', 'z-max'], score: 900 })) as Promise<string>;
  }, [link.slice(-22), upgrades] as const);
  const forget = (device: Page) => device.addInitScript(() => { if (sessionStorage.old === '1') { sessionStorage.old = '2'; for (const key of Object.keys(localStorage)) if (key.endsWith('-2') || key.endsWith('fresh-start')) localStorage.removeItem(key); } });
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
