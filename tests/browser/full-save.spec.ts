import type { Page } from '@playwright/test';
import { onRequestPost, onRequestPut } from '../../functions/api/save';
import { SITE } from '../../functions/shared';
import { BADGES } from '../../src/badges';
import { STOCK_IDS, WEB } from '../../src/balance';
import { clean, type Keys, keysOf, newKey, seal, total, unseal } from '../../src/save';
import { database } from '../unit/d1';
import { expect, loaded, test } from './game';

/* Links that so many devices have joined, with everything reached, that not all of it fits; and saves with more in them than this version knows. The real function, with a database in memory. */

let db: ReturnType<typeof database>, key: string, keys: Keys, requests: string[];
test.beforeEach(async () => {
  db = database();
  key = newKey();
  keys = await keysOf(key);
  requests = [];
});
test.afterEach(() => db.sqlite.close());

const nodes = (n: typeof WEB): string[] => [n.id, ...n.next.flatMap(nodes)];
const EACH = 1000, T = 1.8e12;
const run = (at: number, score: number) => ({ at, score, wave: 100, kills: 12_345, ram: 123_456, upgrades: 40 });
const everything = (devices: number) => clean({
  era: 1000, since: 1000, devices: Object.fromEntries(Array.from({ length: devices }, (_, i) => [`dabc${100 + i}`, [EACH, EACH]])), owned: nodes(WEB), done: BADGES.map((b) => b.id),
  stock: Object.fromEntries(STOCK_IDS.map((id) => [id, 9])), score: 1_234_567, metres: 88.12345678901234, streak: 1234,
  runs: Array.from({ length: 40 }, (_, i) => Object.values(run(T + i * 1e6, 1_234_567 - i))), throws: Array.from({ length: 10 }, (_, i) => [T + i, 88.12345678901234 - i]), streaks: Array.from({ length: 10 }, (_, i) => [T + i, 1234 - i]),
  settings: { name: ['W'.repeat(16), T], board: ['x'.repeat(22), T] },
});
const call = (method: string, body: string) => ({ POST: onRequestPost, PUT: onRequestPut }[method]!)({ env: { DB: db.DB as any }, request: new Request(`${SITE}/api/save`, { method, headers: { Origin: SITE }, body }) });
const saved = async () => unseal(keys, db.sqlite.prepare('SELECT data FROM saves').get()!.data as string);

/** Opens the link on a device that has earned so much by itself, in as many runs. */
async function join(page: Page, ram: number, runs: number) {
  await page.route('**/api/board', (route) => route.fulfill({ status: 204 }));
  await page.route('**/api/save', async (route) => {
    const method = route.request().method(), answer = await call(method, route.request().postData()!);
    requests.push(`${method} ${answer.status}`);
    await route.fulfill({ status: answer.status, body: await answer.text() });
  });
  await page.addInitScript((items) => { for (const [name, value] of Object.entries(items)) localStorage[`wafer-games.${name}`] ??= value; }, {
    'progress-2': JSON.stringify({ ram, owned: [], stock: {} }), 'scores-2': JSON.stringify({ runs: Array.from({ length: runs }, (_, i) => run(T - 1e9 * runs + i, 500 + i)), throws: [], streaks: [] }),
  });
  await page.goto(`/#sync=${key}`);
  await loaded(page);
  await page.click('#join-yes');
}
/** As when the player goes to another app and comes back, after some minutes or at once. */
const comeBack = (page: Page, later = true) => page.evaluate((later) => {
  if (later) { const now = Date.now; Date.now = () => now() + 300_000; }
  document.dispatchEvent(new Event('visibilitychange'));
}, later);
const status = (page: Page) => page.locator('#sync-status');
/** What is on the device: the RAM of all, and how many of its own runs, which are the poor ones. */
const kept = (page: Page) => page.evaluate(() => ({ ram: (window as any).game.progress.lifetime as number, runs: JSON.parse(localStorage['wafer-games.scores-2']).runs.filter((r: { score: number }) => r.score < 1000).length as number }));

test('devices on a link with forty others become level, keep their own runs, and stop sending', async ({ page, other }) => {
  await call('PUT', JSON.stringify({ id: keys.id, version: 0, data: await seal(keys, everything(40)) }));
  expect((await saved()).runs.length).toBeLessThan(25);
  await join(page, 40 * EACH + 7, 30);
  await expect(status(page)).toHaveText('Synced.');
  await join(other, 40 * EACH + 12, 20);
  await expect(status(other)).toHaveText('Synced.');
  for (let i = 0; i < 2; i++) for (const device of [page, other]) {
    const before = requests.length;
    await comeBack(device);
    await expect.poll(() => requests.length).toBeGreaterThan(before);
    await expect(status(device)).toHaveText('Synced.');
  }
  requests = [];
  for (const device of [page, other]) await comeBack(device);
  await expect.poll(() => requests).toEqual(['POST 200', 'POST 200']);
  await page.waitForTimeout(300);
  expect(requests).toHaveLength(2);
  expect(total((await saved()).devices)[0]).toBe(40 * EACH + 12);
  expect(await kept(page)).toEqual({ ram: 40 * EACH + 12, runs: 30 });
  expect(await kept(other)).toEqual({ ram: 40 * EACH + 12, runs: 20 });
});

test('a link that is full says so, still brings what the others have, and does not keep asking the server', async ({ page }) => {
  let most = 40;
  while (await seal(keys, everything(most + 1)).then(() => true, () => false)) most++;
  await call('PUT', JSON.stringify({ id: keys.id, version: 0, data: await seal(keys, everything(most)) }));
  await join(page, most * EACH + 7, 3);
  await expect(status(page)).toContainText('This link is full');
  expect(await kept(page)).toEqual({ ram: most * EACH + 7, runs: 3 });
  await expect(page.locator('#menu-name')).toHaveText('W'.repeat(16));
  expect(requests).toEqual(['POST 200']);
  // Later it looks for something new again, but the tries in between, as every minute, ask nothing.
  await comeBack(page);
  await expect.poll(() => requests.length).toBe(2);
  await expect(status(page)).toContainText('This link is full');
  await page.waitForTimeout(300);
  for (let i = 0; i < 3; i++) await comeBack(page, false);
  await page.waitForTimeout(300);
  expect(requests).toEqual(['POST 200', 'POST 200']);
  // As the message says: a new link has room again, as all of it counts as this device's.
  await page.click('#open-options');
  await page.click('#sync-leave');
  await page.click('#sync-on');
  await expect(status(page)).toHaveText('The link is ready.');
});

test('what only a later version knows stays in the save when this one adds to it', async ({ page }) => {
  const season = { id: 3, best: [[T, 12.5]] };
  await call('PUT', JSON.stringify({ id: keys.id, version: 0, data: await seal(keys, clean({ era: 1000, since: 1000, devices: { dother: [5, 0] }, settings: { theme: ['dark', T] }, season })) }));
  await join(page, 20, 1);
  await expect(status(page)).toHaveText('Synced.');
  expect(requests).toEqual(['POST 200', 'PUT 200']);
  const now = await saved();
  expect(now).toMatchObject({ season, settings: { theme: ['dark', T] } });
  expect(total(now.devices)[0]).toBe(20);
});
