import type { Page } from '@playwright/test';
import { onRequestDelete, onRequestGet, onRequestPost } from '../../functions/api/board';
import { SITE } from '../../functions/shared';
import { onRequestDelete as deletePlayer, onRequestPost as storeEvent } from '../../functions/api/diagnostics';
import { onRequestDelete as deleteSave, onRequestPost as loadSave, onRequestPut as storeSave } from '../../functions/api/save';
import { database } from '../unit/d1';
import { atSite, expect, loaded, open, play, test } from './game';

/* The World board with the real functions, and a database in memory. */

let db: ReturnType<typeof database>;
let sent: { method: string; body: any }[];
test.beforeEach(() => { db = database(); sent = []; });
test.afterEach(() => db.sqlite.close());

const FUNCTIONS: Record<string, Record<string, (c: any) => Promise<Response>>> = {
  board: { GET: onRequestGet, POST: onRequestPost, DELETE: onRequestDelete }, save: { POST: loadSave, PUT: storeSave, DELETE: deleteSave },
  diagnostics: { POST: storeEvent, DELETE: deletePlayer },
};
async function connect(page: Page, names = ['board', 'save']) {
  for (const name of names) await page.route(`**/api/${name}*`, async (route) => {
    const method = route.request().method(), body = route.request().postData() ?? undefined, { search } = new URL(route.request().url());
    if (name === 'board' && method !== 'GET') sent.push({ method, body: JSON.parse(body!) });
    const answer = await FUNCTIONS[name][method]({ env: { DB: db.DB }, request: new Request(`${SITE}/api/${name}${search}`, { method, headers: { Origin: SITE }, body }) });
    await route.fulfill({ status: answer.status, body: await answer.text() });
  });
}
const shown = (page: Page) => page.locator('#world-lists tbody tr');
const players = () => db.sqlite.prepare('SELECT name, country FROM board_players').all();
async function openWorld(page: Page) {
  await page.click('#open-scores');
  await page.click('#tab-world');
}
const reached = (page: Page) => page.addInitScript(() => {
  if (sessionStorage.given) return;
  sessionStorage.given = 'yes';
  localStorage['wafer-games.scores'] = JSON.stringify({ runs: [{ at: Date.now(), score: 60, wave: 1, kills: 3, ram: 3, upgrades: 0 }], throws: [{ at: Date.now(), value: 31.25 }] });
});

test('entering a name joins the board, with the flag, and leaving erases the results for good', async ({ page }) => {
  await connect(page);
  await open(page);
  await page.click('#play-olympics');
  await play(page, 'olympics', '#lot', 600);
  await page.click('#pause');
  await openWorld(page);
  await expect(page.locator('#world-lists')).toContainText('Nobody yet');
  await expect(page.locator('#world-preview')).toHaveText('a made-up nickname');
  await expect(page.locator('#world-out')).toContainText('Everyone on the internet');
  expect(sent).toEqual([]);
  await page.click('#scores-close');

  await page.click('#open-options');
  await expect(page.locator('#name-seen')).toContainText('on the public World board');
  await expect(page.locator('#on-world')).toBeChecked();
  await page.fill('#name', 'Shit');
  await page.press('#name', 'Enter');
  await expect(page.locator('#name-status')).toContainText('did not pass');
  expect(sent).toEqual([]);
  await page.fill('#name', 'Dana');
  await page.press('#name', 'Enter');
  await expect(page.locator('#on-world')).toBeChecked();
  await expect.poll(players).toEqual([{ name: 'Dana', country: '' }]);
  await page.selectOption('#country', { label: 'Israel' });
  await expect(page.locator('#country-flag')).toHaveText('🇮🇱');
  await expect.poll(players).toEqual([{ name: 'Dana', country: 'IL' }]);
  await page.click('#options-close');

  await openWorld(page);
  await expect(page.locator('#world-me')).toHaveText('🇮🇱Dana');
  await expect(shown(page)).toHaveCount(1);
  await expect(shown(page)).toHaveClass('me');
  await expect(shown(page).locator('[role=img]')).toHaveAttribute('aria-label', 'Israel');
  // Neither the id of the statistics nor anything else goes along.
  expect(Object.keys(sent[0].body).sort()).toEqual(['country', 'ever', 'key', 'mode', 'name', 'now', 'week']);
  await expect(page.locator('#world-in a')).toHaveAttribute('href', 'privacy.html');

  // Another name, and nothing sent twice.
  await page.click('#scores-close');
  await page.click('#open-options');
  await page.fill('#name', 'Noa');
  await page.press('#name', 'Enter');
  await expect.poll(players).toEqual([{ name: 'Noa', country: 'IL' }]);
  await page.click('#options-close');
  const before = sent.length;
  await openWorld(page);
  await expect(shown(page).locator('b')).toHaveText('Noa');
  expect(sent.length).toBe(before);

  await page.click('#world-leave');
  await expect(page.locator('#world-status')).toContainText('erased from the board');
  await expect(page.locator('#world-lists')).toContainText('Nobody yet');
  expect(players()).toEqual([]);
  expect(db.sqlite.prepare('SELECT * FROM board').all()).toEqual([]);

  // Whoever has left is not put back by a new name, only by the switch.
  await page.click('#scores-close');
  await page.click('#open-options');
  await expect(page.locator('#on-world')).not.toBeChecked();
  await page.fill('#name', 'Dana');
  await page.press('#name', 'Enter');
  await expect(page.locator('#on-world')).not.toBeChecked();
  expect(players()).toEqual([]);
  await page.check('#on-world');
  await expect.poll(players).toEqual([{ name: 'Dana', country: 'IL' }]);
  await page.uncheck('#on-world');
  await expect(page.locator('#world-told')).toHaveText('Your results are erased from the board.');
  expect(players()).toEqual([]);
});

test('opting out before entering a name, and a name from before the board, put nobody on it', async ({ page, other }) => {
  for (const p of [page, other]) { await connect(p); await reached(p); }
  await other.addInitScript(() => { localStorage['wafer-games.options'] ??= '{"name":"Dana","times":{"name":5}}'; });
  await Promise.all([open(page), open(other)]);
  await expect(other.locator('#menu-name')).toHaveText('Dana');
  await openWorld(other);
  await expect(other.locator('#world-join')).toBeVisible();

  await page.click('#open-options');
  await page.uncheck('#on-world');
  await page.fill('#name', 'Noa');
  await page.press('#name', 'Enter');
  await expect(page.locator('#menu-name')).toHaveText('Noa');
  await expect(page.locator('#on-world')).not.toBeChecked();
  expect(sent).toEqual([]);
  await other.click('#scores-close');
  await other.click('#open-options');
  await expect(other.locator('#on-world')).not.toBeChecked();
});

test('starting over erases the results from the board', async ({ page }) => {
  await connect(page);
  await reached(page);
  await open(page);
  await openWorld(page);
  await page.click('#world-join');
  await expect(shown(page)).toHaveCount(2);
  await page.click('#scores-close');
  await page.click('#open-options');
  await page.click('#reset');
  await Promise.all([page.waitForEvent('load'), page.click('#reset-yes')]);
  await loaded(page);
  await expect.poll(players).toEqual([]);
  await page.click('#open-options');
  await expect(page.locator('#on-world')).toBeChecked(); // Still on it, with nothing to show yet.
});

test('deleting all data erases it on the server and in the browser, or nothing here when the server fails', async ({ page }) => {
  await atSite(page);
  await connect(page, ['board', 'save', 'diagnostics']);
  await reached(page);
  await open(page);
  await page.click('#open-options');
  await page.fill('#name', 'Dana');
  await page.press('#name', 'Enter');
  await page.click('#sync-on');
  await expect(page.locator('#sync-status')).toHaveText('The link is ready.');
  const count = () => ['board_players', 'board', 'saves', 'players', 'events'].map((t) => Number(db.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()!.n));
  await expect.poll(async () => Math.min(...count())).toBeGreaterThan(0);
  const player = await page.evaluate(() => localStorage['wafer-games.player']);

  await page.click('#erase');
  await expect(page.locator('#erase-text')).toContainText('other devices keep');
  await page.click('#erase-no');
  await expect(page.locator('#erase-sure')).toBeHidden();
  await page.click('#erase');
  await page.evaluate(() => { const real = fetch; window.fetch = (url, how) => (how?.method === 'DELETE' && String(url).includes('diagnostics') ? Promise.reject(new Error('offline')) : real(url, how)); (window as any).back = () => { window.fetch = real; }; });
  await page.click('#erase-yes');
  await expect(page.locator('#erase-status')).toContainText('Not everything could be deleted');
  expect(await page.evaluate(() => [localStorage['wafer-games.player'], !!localStorage['wafer-games.scores']])).toEqual([player, true]);
  await page.evaluate(() => (window as any).back());

  await Promise.all([page.waitForEvent('load'), page.click('#erase-yes')]);
  await loaded(page);
  expect(count().slice(0, 3)).toEqual([0, 0, 0]);
  expect(db.sqlite.prepare('SELECT * FROM events WHERE player = ?').all(player)).toEqual([]);
  expect(db.sqlite.prepare('SELECT * FROM players WHERE id = ?').all(player)).toEqual([]);
  const left = await page.evaluate(() => ({ ...localStorage }));
  expect(left['wafer-games.player']).not.toBe(player);
  expect(JSON.stringify(left)).not.toContain('Dana');
  await expect(page.locator('#menu-name')).toBeHidden();
  await page.click('#open-scores');
  await expect(page.locator('#scores-best')).toContainText('No finished run yet');
});

test('names of strangers are only text, and a broken answer does no harm', async ({ page }) => {
  await connect(page);
  await open(page);
  await page.route('**/api/board?*', (route) => route.fulfill({ json: { defense: [{ name: '<img src=x onerror=alert(1)>', country: 'IL', value: 5000, wave: 9 }, { name: 7 }, null], olympics: [] } }));
  await openWorld(page);
  await expect(shown(page)).toHaveCount(1);
  await expect(shown(page).locator('b')).toHaveText('<img src=x onerror=alert(1)>');
  expect(await page.locator('#world-lists img').count()).toBe(0);
  await page.route('**/api/board?*', (route) => route.fulfill({ body: 'not JSON' }));
  await page.locator('[name=span][value=all]').check();
  await expect(page.locator('#world-lists')).toContainText('could not be loaded');
});

test('the owner hides a player on the statistics page', async ({ page }) => {
  const row = { id: 'a'.repeat(32), name: '<b>Dana</b>', country: 'IL', hidden: 0, score: 60, metres: null };
  await page.route('**/api/diagnostics?*', (route) => route.fulfill({ json: {
    totals: [{}], runs: [{}], lots: [{}], practice: [{}], counts: [{}], modes: [], days: [], waves: [], badges: [], upgrades: [], devices: [], countries: [], shares: [], errors: [],
  } }));
  await page.route('**/api/moderate', (route) => {
    expect(route.request().headers().authorization).toBe('Bearer secret');
    if (route.request().method() === 'GET') return route.fulfill({ json: { players: [row] } });
    expect(route.request().postDataJSON()).toEqual({ id: row.id, hidden: !row.hidden });
    row.hidden = 1 - row.hidden;
    return route.fulfill({ status: 204 });
  });
  await page.goto('/stats.html');
  await expect(page.locator('#world')).toBeHidden();
  await page.fill('#key', 'secret');
  await page.click('#login button');
  await expect(page.locator('#world th')).toHaveText('<b>Dana</b> (IL)');
  await page.locator('#world button').click();
  await expect(page.locator('#world button')).toHaveText('Show');
  await expect(page.locator('#world-message')).toContainText('is hidden');
});

test('two synced devices share their lines on the board', async ({ page, other }) => {
  for (const p of [page, other]) await connect(p);
  await reached(page);
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { (window as any).copied = s; } } }));
  await open(page);
  await openWorld(page);
  await page.click('#world-join');
  await expect(shown(page)).toHaveCount(2);
  await page.click('#scores-close');
  await page.click('#open-options');
  await page.click('#sync-on');
  await expect(page.locator('#sync-status')).toHaveText('The link is ready.');
  await page.locator('#sync-share').getByRole('button', { name: 'Copy link' }).click();
  const link = await page.evaluate(() => (window as any).copied as string);
  await other.goto(`/${new URL(link).hash}`);
  await loaded(other);
  await other.click('#join-yes');
  await openWorld(other);
  await expect(other.locator('#world-in')).toBeVisible();
  await expect(shown(other)).toHaveCount(2);
  expect(players()).toHaveLength(1);
  expect(new Set(sent.map((s) => s.body.key)).size).toBe(1);
  expect(sent.some((s) => s.method === 'DELETE')).toBe(false);
});
