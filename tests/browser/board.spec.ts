import type { Page } from '@playwright/test';
import { onRequestDelete, onRequestGet, onRequestPost } from '../../functions/api/board';
import { onRequestPost as askTicket } from '../../functions/api/ticket';
import { makeTicket, SITE } from '../../functions/shared';
import { onRequestDelete as deletePlayer, onRequestPost as storeEvent } from '../../functions/api/diagnostics';
import { onRequestDelete as deleteSave, onRequestPost as loadSave, onRequestPut as storeSave } from '../../functions/api/save';
import { boardId, type BoardMode, quickest } from '../../src/world';
import { database } from '../unit/d1';
import { atSite, expect, loaded, open, play, state, test } from './game';

/* The World board with the real functions, and a database in memory. */

let db: ReturnType<typeof database>;
let sent: { method: string; body: any }[];
test.beforeEach(() => { db = database(); sent = []; });
test.afterEach(() => db.sqlite.close());

const TICKET_KEY = 'signs tickets', HOUR = 3_600_000;
/** The tests play faster than real time, so a ticket has to be from earlier. */
const earlier = async (key: string, mode: BoardMode) => makeTicket(TICKET_KEY, mode, await boardId(key), Date.now() - HOUR);

const FUNCTIONS: Record<string, Record<string, (c: any) => Promise<Response>>> = {
  board: { GET: onRequestGet, POST: onRequestPost, DELETE: onRequestDelete }, save: { POST: loadSave, PUT: storeSave, DELETE: deleteSave },
  diagnostics: { POST: storeEvent, DELETE: deletePlayer },
};
async function connect(page: Page, names = ['board', 'save']) {
  await page.route('**/api/ticket', async (route) => {
    const body = route.request().postData()!, { key, mode } = JSON.parse(body);
    const answer = await askTicket({ env: { TICKET_KEY }, request: new Request(`${SITE}/api/ticket`, { method: 'POST', headers: { Origin: SITE }, body }) });
    await route.fulfill({ status: answer.status, json: answer.ok ? { ticket: await earlier(key, mode) } : await answer.json() });
  });
  for (const name of names) await page.route(`**/api/${name}*`, async (route) => {
    const method = route.request().method(), body = route.request().postData() ?? undefined, { search } = new URL(route.request().url());
    if (name === 'board' && method !== 'GET') sent.push({ method, body: JSON.parse(body!) });
    const answer = await FUNCTIONS[name][method]({ env: { DB: db.DB, TICKET_KEY }, request: new Request(`${SITE}/api/${name}${search}`, { method, headers: { Origin: SITE }, body }) });
    await route.fulfill({ status: answer.status, body: await answer.text() });
  });
}
const shown = (page: Page) => page.locator('#world-lists tbody tr');
const players = () => db.sqlite.prepare('SELECT name, country FROM board_players').all();
async function openWorld(page: Page) {
  await page.click('#open-scores');
  await page.click('#tab-world');
}
/** Scores from before joining, or typed into the storage by hand. */
const scored = (page: Page) => page.addInitScript(() => {
  if (sessionStorage.scored) return;
  sessionStorage.scored = 'yes';
  localStorage['wafer-games.scores-2'] = JSON.stringify({ runs: [{ at: Date.now(), score: 60, wave: 1, kills: 3, ram: 3, upgrades: 0 }], throws: [{ at: Date.now(), value: 31.25 }] });
});
/** On the board already, with a result of each mode that is still to be sent. */
async function joined(page: Page, key = 'k'.repeat(22), metres = 31.25) {
  const result = async (mode: BoardMode, entry: number[]) => ({ ticket: await earlier(key, mode), entry });
  const waiting = { defense: await result('defense', [60, 1, 3]), olympics: await result('olympics', [metres]) };
  await page.addInitScript(([key, board]) => {
    if (sessionStorage.given) return;
    sessionStorage.given = 'yes';
    localStorage['wafer-games.options'] = JSON.stringify({ board: key, times: { board: 5 } });
    localStorage['wafer-games.board-2'] = board;
  }, [key, JSON.stringify({ key, profile: '', sent: {}, waiting })]);
}

for (const [done, early, title] of [['"early"', 1, 'Early Adopter'], ['"early","cog"', 2, 'Cog of the Month Award']] as const) test(`the badge of the ${title} stands next to the nickname`, async ({ page }) => {
  await connect(page);
  await page.addInitScript((done) => { localStorage['wafer-games.achievements-2'] ??= `{"done":[${done}],"bonks":0}`; }, done);
  await open(page);
  await page.click('#open-options');
  await page.fill('#name', 'Dana');
  await page.press('#name', 'Enter');
  await expect.poll(() => sent.at(-1)?.body.early).toBe(early);
  await page.click('#options-close');
  await openWorld(page);
  await expect(page.locator('#world-me').getByRole('img', { name: title })).toBeVisible();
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
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body.result).toBeNull(); // The lot from before does not count.
  expect(players()).toEqual([]);
  await page.click('#options-close');
  await page.click('#play-olympics');
  await play(page, 'olympics', '#lot', 600);
  await expect.poll(players).toEqual([{ name: 'Dana', country: '' }]);
  const lot = sent.length; // Once for the whole lot.
  expect(lot).toBe(2);
  // Exactly what was thrown: rounded twice, the board could show 35.1 m for a throw that the game calls 35.2 m.
  expect(await page.evaluate(() => JSON.parse(localStorage['wafer-games.scores-2']).throws.map((t: any) => t.value))).toContain(sent[1].body.result.entry[0]);
  await page.click('#pause');
  await page.click('#open-options');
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
  expect(Object.keys(sent[0].body).sort()).toEqual(['country', 'early', 'key', 'name', 'result']);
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
  const left = sent.length;
  await page.check('#on-world');
  await expect.poll(() => sent.length).toBe(left + 1);
  expect(players()).toEqual([]); // Afresh, so with nothing to show yet.
  await page.uncheck('#on-world');
  await expect(page.locator('#world-told')).toHaveText('Your results are erased from the board.');
  expect(players()).toEqual([]);
});

test('opting out before entering a name, and a name from before the board, put nobody on it', async ({ page, other }) => {
  for (const p of [page, other]) { await connect(p); await scored(p); }
  await other.addInitScript(() => { localStorage['wafer-games.options'] ??= '{"name":"Dana","times":{"name":5}}'; });
  await Promise.all([open(page), open(other)]);
  await expect(other.locator('#menu-name')).toHaveText('Dana');
  await openWorld(other);
  await expect(other.locator('#world-join')).toBeVisible();
  expect(sent).toEqual([]);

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

test('saved scores never get on the board, however they got there', async ({ page }) => {
  await connect(page);
  await scored(page);
  await open(page);
  await openWorld(page);
  await page.click('#world-join');
  await expect(page.locator('#world-status')).toContainText('Your next runs and throws count');
  await expect(page.locator('#world-lists')).toContainText('Nobody yet');
  expect(sent.map((m) => m.body.result)).toEqual([null]);
  expect(players()).toEqual([]);
});

test('a run is sent when it ends, and takes longer than the server asks for', async ({ page }) => {
  await connect(page);
  await joined(page);
  await open(page);
  await expect.poll(() => db.sqlite.prepare('SELECT COUNT(*) AS n FROM board_players').get()!.n).toBe(1);
  await page.click('#play-defense');
  const seconds = await play(page, 'game', '#over', 900), { score, wave, kills } = await state(page);
  expect(wave).toBeGreaterThan(1);
  expect(seconds).toBeGreaterThan(quickest('defense', [score, wave, kills]));
  await expect.poll(() => sent.at(-1)!.body.result?.entry).toEqual([score, wave, kills]);
  await expect.poll(() => db.sqlite.prepare("SELECT value FROM board WHERE mode = 'defense-2' AND week = 0").get()!.value).toBe(score);
  await expect(page.locator('#over-board')).toBeEmpty();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage['wafer-games.achievements-2'] ?? '{}').done)).toContain('er');
});

test('a result that does not get on the board says why', async ({ page }) => {
  page.removeAllListeners('console'); // It logs the refusals.
  let tickets = 503, results = 204;
  await connect(page);
  await page.route('**/api/ticket', (route) => (tickets === 200 ? route.fallback() : route.fulfill({ status: tickets, json: { error: 'not configured' } })));
  await page.route('**/api/board', (route) => (results === 204 || !JSON.parse(route.request().postData()!).result ? route.fallback() : route.fulfill({ status: results, json: { error: 'x' } })));
  await page.addInitScript((key) => { localStorage['wafer-games.options'] ??= JSON.stringify({ board: key, times: { board: 5 } }); }, 'k'.repeat(22));
  await open(page);
  await page.click('#play-defense');
  await play(page, 'game', '#over', 900);
  await expect(page.locator('#over-board')).toHaveText('The World board could not be reached, so this result does not count there.');
  expect(players()).toEqual([]);

  await page.reload();
  await loaded(page);
  await page.click('#play-olympics');
  const note = page.locator('#lot-board'), lot = async () => {
    await play(page, 'olympics', '#lot', 600);
    await expect(page.locator('#lot')).toBeVisible();
  };
  await lot();
  await expect(note).toContainText('could not be reached');
  tickets = 200;
  results = 502;
  await page.click('#next-lot');
  await lot();
  await expect(note).toHaveText('Not on the World board yet. The game will try again.');
  results = 400;
  await page.click('#next-lot');
  await lot();
  await expect(note).toHaveText('The World board did not accept this result.');
  results = 204;
  await page.click('#next-lot');
  await lot();
  await expect.poll(players).toHaveLength(1);
  await expect(note).toBeEmpty();
});

test('a run in which the player joins the board says that only the next one counts', async ({ page }) => {
  await connect(page);
  await open(page);
  await page.click('#play-olympics');
  await page.evaluate(() => (window as any).olympics.update(0.1));
  await page.keyboard.press('Escape');
  await page.click('#open-options');
  await page.fill('#name', 'Dana');
  await page.press('#name', 'Enter');
  await page.click('#options-close');
  await page.click('#resume');
  await play(page, 'olympics', '#lot', 600);
  await expect(page.locator('#lot-board')).toContainText('You joined the World board after this began');
  expect(players()).toEqual([]);
});

test('a player of the first version of the board stays on it', async ({ page }) => {
  await connect(page);
  await page.addInitScript(() => {
    const key = 'k'.repeat(22);
    localStorage['wafer-games.options'] ??= JSON.stringify({ board: key, times: { board: 5 } });
    localStorage['wafer-games.board-2'] ??= JSON.stringify({ key, sent: { olympics: '["Dana","IL",[31.25],[2972,[31.25]],"2026-12"]' } });
  });
  await open(page);
  await page.click('#play-olympics');
  await play(page, 'olympics', '#lot', 600);
  await expect.poll(players).toHaveLength(1);
  expect(sent.some((m) => m.method === 'DELETE')).toBe(false);
});

test('starting over erases the results from the board', async ({ page }) => {
  await connect(page);
  await joined(page);
  await open(page);
  await openWorld(page);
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
  await joined(page);
  await scored(page);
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
  expect(await page.evaluate(() => [localStorage['wafer-games.player'], !!localStorage['wafer-games.scores-2']])).toEqual([player, true]);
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
  const row = { id: 'a'.repeat(32), name: '<b>Dana</b>', country: 'IL', hidden: 0, score: 60, metres: null, doubts: ['Zombie attack: unusually <i>fast</i>'] };
  await page.route('**/api/diagnostics?*', (route) => route.fulfill({ json: {
    totals: [{}], runs: [{}], lots: [{}], practice: [{}], counts: [{}], weapons: [{}], progress: [{}], modes: [], days: [], waves: [], lengths: [], badges: [], upgrades: [], devices: [], countries: [], shares: [], errors: [],
    before: [{ began: null, now: Date.now() }], funnel: [{}], retention: [{}], spread: [{}], hours: [], habits: [], power: [], after: [], attempts: [], throws: [],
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
  await expect(page.locator('#world th')).toHaveText('<b>Dana</b> (IL)Zombie attack: unusually <i>fast</i>');
  await expect(page.locator('#world th small')).toBeVisible();
  await page.locator('#world button').click();
  await expect(page.locator('#world button')).toHaveText('Show');
  await expect(page.locator('#world-message')).toContainText('is hidden');
});

test('two synced devices share their lines on the board', async ({ page, other }) => {
  for (const p of [page, other]) await connect(p);
  await joined(page);
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { (window as any).copied = s; } } }));
  await open(page);
  await openWorld(page);
  await expect(shown(page)).toHaveCount(2);
  await page.click('#scores-close');
  await page.click('#open-options');
  await page.click('#sync-on');
  await expect(page.locator('#sync-status')).toHaveText('The link is ready.');
  await page.locator('#sync-share').getByRole('button', { name: 'Copy link' }).click();
  const link = await page.evaluate(() => (window as any).copied as string);
  await other.goto(`/${new URL(link).hash}`);
  await loaded(other);
  await expect(other.locator('#join-text')).toContainText('The link is on the World board, so this device joins it. You can leave in the options.');
  await other.click('#join-yes');
  await openWorld(other);
  await expect(other.locator('#world-in')).toBeVisible();
  await expect(shown(other)).toHaveCount(2);
  expect(players()).toHaveLength(1);
  expect(new Set(sent.map((s) => s.body.key)).size).toBe(1);
  expect(sent.some((s) => s.method === 'DELETE')).toBe(false);
});

for (const [where, leave] of [
  ['in the options', async (p: Page) => { await p.click('#open-options'); await p.uncheck('#on-world'); }],
  ['on the board', async (p: Page) => { await openWorld(p); await p.click('#world-leave'); }],
] as const) test(`who leaves the board ${where} has left it on the other devices too, even if this one stops syncing right after`, async ({ page, other }) => {
  for (const p of [page, other]) await connect(p);
  await joined(page);
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { (window as any).copied = s; } } }));
  await open(page);
  await page.click('#open-options');
  await page.click('#sync-on');
  await expect(page.locator('#sync-status')).toHaveText('The link is ready.');
  await page.locator('#sync-share').getByRole('button', { name: 'Copy link' }).click();
  await other.goto(`/${new URL(await page.evaluate(() => (window as any).copied as string)).hash}`);
  await loaded(other);
  await other.click('#join-yes');
  const board = (p: Page) => p.evaluate(() => JSON.parse(localStorage['wafer-games.options']).board as string);
  const version = () => db.sqlite.prepare('SELECT version FROM saves').get()!.version as number;
  expect(await board(other)).toBe('k'.repeat(22));
  await expect.poll(players).toHaveLength(1);

  const before = version();
  await leave(other);
  await expect.poll(version).toBeGreaterThan(before); // At once, not with the next sync in a minute.
  await other.evaluate(() => document.getElementById('sync-leave')!.click());
  await expect(other.locator('#sync-status')).toHaveText('This device no longer syncs. The link still works on the others.');
  await page.reload();
  await loaded(page);
  await expect.poll(() => board(page)).toBe('');
  expect(players()).toEqual([]);
});

test('two devices that were both on the board keep the best of both when they are linked', async ({ page, other }) => {
  const KEY = 'k'.repeat(22), OTHER = 'q'.repeat(22);
  const lines = () => db.sqlite.prepare("SELECT value FROM board WHERE week = 0 AND mode = 'olympics' ORDER BY value").all().map((r) => r.value);
  for (const p of [page, other]) await connect(p);
  await joined(page);
  await joined(other, OTHER, 60.5);
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { (window as any).copied = s; } } }));
  await open(page);
  await expect.poll(lines).toEqual([31.25]);
  await page.click('#open-options');
  await page.click('#sync-on');
  await expect(page.locator('#sync-status')).toHaveText('The link is ready.');
  await page.locator('#sync-share').getByRole('button', { name: 'Copy link' }).click();
  const link = await page.evaluate(() => (window as any).copied as string);

  // The board cannot be reached at first, so the other device still has its results to send, for its old key.
  await other.addInitScript(() => {
    const real = fetch;
    window.fetch = (url, how) => (String(url).startsWith('api/board') ? Promise.reject(new Error('offline')) : real(url, how));
    (window as any).back = () => { window.fetch = real; };
  });
  await other.goto(`/${new URL(link).hash}`);
  await loaded(other);
  await expect(other.locator('#join-text')).toContainText('The best of both is kept');
  await expect(other.locator('#join-text')).not.toContainText('World board'); // It is on the board already.
  await other.click('#join-yes');
  await expect.poll(() => other.evaluate(() => JSON.parse(localStorage['wafer-games.board-2']).into)).toBe(KEY);
  expect(lines()).toEqual([31.25]);
  await other.evaluate(() => (window as any).back());
  await openWorld(other);
  await expect.poll(lines).toEqual([60.5]);
  await expect.poll(players).toHaveLength(1);
  expect(sent.filter((m) => m.method === 'DELETE').map((m) => m.body)).toEqual([{ key: OTHER, into: KEY }]);

  // Leaving still erases all of it.
  await other.click('#world-leave');
  await expect.poll(players).toEqual([]);
  expect(lines()).toEqual([]);
});

test('whoever has left the board is told before a sync link brings them back, and can say no', async ({ page, other }) => {
  for (const p of [page, other]) await connect(p);
  await joined(page);
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { (window as any).copied = s; } } }));
  await open(page);
  await expect.poll(players).toHaveLength(1);
  await page.click('#open-options');
  await page.click('#sync-on');
  await expect(page.locator('#sync-status')).toHaveText('The link is ready.');
  await page.locator('#sync-share').getByRole('button', { name: 'Copy link' }).click();
  const link = await page.evaluate(() => (window as any).copied as string);

  await joined(other, 'q'.repeat(22), 60.5);
  await open(other);
  await expect.poll(players).toHaveLength(2);
  await openWorld(other);
  await other.click('#world-leave');
  await expect.poll(players).toHaveLength(1);
  const board = () => other.evaluate(() => JSON.parse(localStorage['wafer-games.options']).board as string);
  const follow = async () => {
    await other.goto('/privacy.html'); // Otherwise only the part after # changes, and the page is not loaded again.
    await other.goto(`/${new URL(link).hash}`);
    await loaded(other);
    await expect(other.locator('#join-text')).toContainText('so this device joins it again. You can leave in the options.');
  };
  await follow();
  await other.click('#join-no');
  expect(await board()).toBe('');
  await follow();
  await other.click('#join-yes');
  expect(await board()).toBe('k'.repeat(22));
});
