import type { Page } from '@playwright/test';
import { onRequestDelete, onRequestGet, onRequestPost } from '../../functions/api/board';
import { onRequestGet as listPlayers, onRequestPost as moderate } from '../../functions/api/moderate';
import { onRequestPost as askReceipt } from '../../functions/api/receipt';
import { onRequestPost as askTicket } from '../../functions/api/ticket';
import { makeReceipt, makeTicket, SITE } from '../../functions/shared';
import { onRequestDelete as deletePlayer, onRequestPost as storeEvent } from '../../functions/api/diagnostics';
import { onRequestDelete as deleteSave, onRequestPost as loadSave, onRequestPut as storeSave } from '../../functions/api/save';
import { boardId, type BoardMode, quickest, TICKETS_SINCE, weekOf } from '../../src/world';
import { database } from '../unit/d1';
import { atSite, expect, loaded, open, play, state, test } from './game';

/* The World board with the real functions, and a database in memory. */

let db: ReturnType<typeof database>;
let sent: { method: string; body: any }[];
/** What was asked of api/receipt. */
let asked: any[];
test.beforeEach(() => { db = database(); sent = []; asked = []; });
test.afterEach(() => db.sqlite.close());

/** The statistics while there are none, for the page at /stats. */
const STATS = {
  totals: [{}], runs: [{}], lots: [{}], practice: [{}], counts: [{}], weapons: [{}], progress: [{}], modes: [], days: [], waves: [], lengths: [], badges: [], upgrades: [], devices: [], countries: [], shares: [], errors: [],
  before: [{ began: null, now: Date.now() }], funnel: [{}], retention: [{}], spread: [{}], hours: [], habits: [], power: [], after: [], attempts: [], throws: [],
};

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
  await page.route('**/api/receipt', async (route) => {
    const body = route.request().postData()!;
    asked.push(JSON.parse(body));
    const answer = await askReceipt({ env: { TICKET_KEY }, request: new Request(`${SITE}/api/receipt`, { method: 'POST', headers: { Origin: SITE }, body }) });
    await route.fulfill({ status: answer.status, json: await answer.json() });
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
const lines = (mode = 'olympics', week = 0) => db.sqlite.prepare('SELECT value, unproven FROM board WHERE mode = ? AND (week = 0) = ? ORDER BY value').all(mode, week ? 0 : 1).map((r) => [r.value, r.unproven]);
const own = (page: Page) => page.evaluate(() => JSON.parse(localStorage['wafer-games.board-own'])) as Promise<{ key: string; joined: boolean; receipts: Record<string, any[]>; handed: boolean }>;
/** Whether the player has joined with a click on the World tab. */
async function join(page: Page) {
  await openWorld(page);
  await page.click('#world-out [type=submit]');
  await expect(page.locator('#world-status')).toContainText('Your best results so far are included');
}
/** Scores with no ticket, though they are from after the release with tickets for everyone. */
const scored = (page: Page) => page.addInitScript((at) => {
  if (sessionStorage.scored) return;
  sessionStorage.scored = 'yes';
  localStorage['wafer-games.scores-2'] = JSON.stringify({ runs: [{ at, score: 60, wave: 1, kills: 3, ram: 3, upgrades: 0 }], throws: [{ at, value: 31.25 }] });
}, TICKETS_SINCE);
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
  await expect(page.locator('#world-out')).toContainText('Public, so not your full name.');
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
  await expect.poll(players).toEqual([{ name: 'Dana', country: '' }]); // The lot from before counts.
  expect(sent.map((m) => Object.keys(m.body.result))).toEqual([['receipt', 'release']]); // Once for the whole lot.
  // Exactly what was thrown: rounded twice, the board could show 35.1 m for a throw that the game calls 35.2 m.
  expect(await page.evaluate(() => Math.max(...JSON.parse(localStorage['wafer-games.scores-2']).throws.map((t: any) => t.value)))).toBe(lines()[0][0]);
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
  await expect(other.locator('#world-out')).toBeVisible();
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

test('saved scores without a ticket never get on the board', async ({ page }) => {
  await connect(page);
  await scored(page);
  await open(page);
  await join(page);
  await expect(page.locator('#world-lists')).toContainText('Nobody yet');
  expect(asked).toEqual([]);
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

/* ---------- Before joining ---------- */

test('a run and a lot from before joining are on the board after it, for this week and all time', async ({ page }) => {
  await connect(page);
  await open(page);
  await page.click('#play-defense');
  await play(page, 'game', '#over', 900);
  const { score } = await state(page);
  await expect.poll(async () => Object.keys((await own(page)).receipts)).toEqual(['defense']);
  await expect(page.locator('#over-board')).toBeEmpty();
  await page.click('#again');
  await page.keyboard.press('Escape');
  await page.click('#play-olympics');
  await play(page, 'olympics', '#lot', 600);
  await expect.poll(async () => Object.keys((await own(page)).receipts).sort()).toEqual(['defense', 'olympics']);
  expect(asked.map((a) => a.mode)).toEqual(['defense', 'olympics']); // Once for each, when it was over.
  expect(sent).toEqual([]);
  for (const table of ['board', 'board_players']) expect(db.sqlite.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
  await page.click('#pause');

  const { key, receipts } = await own(page);
  await join(page);
  await expect(shown(page)).toHaveCount(2);
  for (const week of [0, 1]) expect([lines('defense-2', week), lines('olympics', week)]).toEqual([[[score, 0]], [[receipts.olympics[0].entry[0], 0]]]);
  expect(sent.map((m) => m.body.key)).toEqual([key, key]);
  expect(await own(page)).toMatchObject({ key, joined: true, receipts: { defense: [], olympics: [] } });
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage['wafer-games.achievements-2']).done)).toContain('er');

  // Leaving takes all of it, and the next results are collected under another key.
  await page.click('#world-leave');
  await expect(page.locator('#world-status')).toContainText('erased from the board');
  expect(lines()).toEqual([]);
  const next = await own(page);
  expect(next).toMatchObject({ joined: false, receipts: {} });
  expect(next.key).not.toBe(key);
});

test('a lot in which the player joins the board counts', async ({ page }) => {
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
  await expect.poll(players).toHaveLength(1);
  await expect(page.locator('#lot-board')).toBeEmpty();
});

test('whoever was offline at the start or the end of a lot is told that it cannot count, but not those who have opted out', async ({ page, other }) => {
  for (const p of [page, other]) {
    p.removeAllListeners('console'); // It logs the failures.
    await connect(p);
  }
  let down = 'ticket';
  for (const p of [page, other]) for (const what of ['ticket', 'receipt']) await p.route(`**/api/${what}`, (route) => (down === what ? route.abort() : route.fallback()));
  await other.addInitScript(() => { localStorage['wafer-games.options'] ??= '{"board":"","times":{"board":5}}'; });
  const lot = async (p: Page) => {
    await play(p, 'olympics', '#lot', 600);
    await expect(p.locator('#lot')).toBeVisible();
  };
  for (const p of [page, other]) {
    await open(p);
    await p.click('#play-olympics');
    await lot(p);
  }
  const note = page.locator('#lot-board'), TEXT = 'The World board could not be reached, so this result cannot count there if you join.';
  await expect(note).toHaveText(TEXT);
  down = 'receipt';
  await page.click('#next-lot');
  await lot(page);
  await expect(note).toHaveText(TEXT);
  expect((await own(page)).receipts).toEqual({});
  down = '';
  await page.click('#next-lot');
  await lot(page);
  await expect.poll(async () => Object.keys((await own(page)).receipts)).toEqual(['olympics']);
  await expect(note).toBeEmpty();

  await expect(other.locator('#lot-board')).toBeEmpty();
  await other.click('#next-lot');
  await lot(other);
  await expect.poll(async () => Object.keys((await own(other)).receipts)).toEqual(['olympics']); // Checked all the same.
  expect(sent).toEqual([]);
});

test('the key for the board and the id of the statistics are never sent together', async ({ page }) => {
  await atSite(page);
  await connect(page, ['board', 'save', 'diagnostics']);
  const requests: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/')) requests.push(`${r.url()} ${r.postData()}`); });
  await open(page);
  await page.click('#play-olympics');
  await play(page, 'olympics', '#lot', 600);
  await expect.poll(async () => Object.keys((await own(page)).receipts)).toEqual(['olympics']);
  await page.click('#pause');
  const { key } = await own(page), id = await page.evaluate(() => localStorage['wafer-games.player'] as string);
  await join(page);
  for (const secret of [key, id]) expect(requests.some((r) => r.includes(secret))).toBe(true);
  expect(requests.filter((r) => r.includes(key) && r.includes(id))).toEqual([]);
});

test.describe('results from before there were tickets for everyone', () => {
  // Shortly after the release, for the functions and in the browser.
  const real = Date.now, shift = TICKETS_SINCE + HOUR / 2 - Date.now();
  test.beforeEach(() => { Date.now = () => real() + shift; });
  test.afterEach(() => { Date.now = real; });
  const old = async (page: Page) => {
    await page.addInitScript((shift) => { const real = Date.now; Date.now = () => real() + shift; }, shift);
    await page.addInitScript((at) => {
      if (sessionStorage.old) return;
      sessionStorage.old = 'yes';
      const run = { wave: 1, kills: 3, ram: 3, upgrades: 0 };
      localStorage['wafer-games.scores-2'] = JSON.stringify({
        runs: [{ at: at - 20 * 86_400_000, score: 90, ...run }, { at: at - 5000, score: 60, ...run }, { at: at - 4000, score: 30, ...run }, { at: at - 3000, score: 9e9, ...run }],
        throws: [{ at: 0, value: 40 }, { at: at + 1000, value: 50 }],
      });
      localStorage['wafer-games.nights'] = JSON.stringify({ nights: [[at - 6000, 100, 40]] });
    }, TICKETS_SINCE);
  };

  test('are handed in once, and are on the board after joining, however much later', async ({ page }) => {
    await connect(page);
    await old(page);
    await open(page);
    await expect.poll(async () => (await own(page)).handed).toBe(true);
    // The best of all time and of this week, without what the game cannot give or what is from after the release.
    expect(asked.map((a) => [a.mode, a.entry])).toEqual([['defense', [90, 1, 3]], ['defense', [60, 1, 3]], ['night', [100, 40]], ['olympics', [40]]]);
    expect(sent).toEqual([]);
    await page.reload();
    await loaded(page);
    await join(page);
    await expect(shown(page)).toHaveCount(2);
    expect(asked).toHaveLength(4);
    expect([lines('defense-2'), lines('defense-2', 1), lines('night'), lines('olympics'), lines('olympics', 1)]).toEqual([[[90, 1]], [[60, 1]], [[100, 1]], [[40, 1]], []]);
  });

  test('of a player who is on the board already are sent at once, but not what is there', async ({ page }) => {
    await connect(page);
    await old(page);
    await page.addInitScript(([key, week]) => {
      localStorage['wafer-games.options'] ??= JSON.stringify({ board: key, times: { board: 5 } });
      localStorage['wafer-games.board-2'] ??= JSON.stringify({ key, profile: '', sent: { night: [week, 100, 40] }, waiting: {}, into: '' });
    }, ['k'.repeat(22), weekOf(TICKETS_SINCE)] as const);
    await open(page);
    await expect.poll(() => lines('olympics')).toEqual([[40, 1]]);
    expect(lines('defense-2')).toEqual([[90, 1]]);
    expect(asked.map((a) => a.mode)).toEqual(['defense', 'defense', 'olympics']);
    expect(new Set(asked.map((a) => a.key))).toEqual(new Set(['k'.repeat(22)]));
    // They hold back no lower one, as the owner may strike them out.
    expect(await page.evaluate(() => JSON.parse(localStorage['wafer-games.board-2']).sent)).toEqual({ night: [weekOf(TICKETS_SINCE), 100, 40] });
  });

  test('are marked on the statistics page, where the owner takes a single one off the board and puts it back', async ({ page, other }) => {
    await connect(page);
    await old(page);
    await open(page);
    await join(page);
    await expect.poll(() => lines('olympics')).toEqual([[40, 1]]);
    const id = await boardId('n'.repeat(22));
    db.sqlite.prepare("INSERT INTO board_players (id, name, country, hidden, day) VALUES (?, 'Noa', '', 0, 1)").run(id);
    db.sqlite.prepare("INSERT INTO board (player, mode, week, value, wave, at) VALUES (?, 'olympics', 0, 20, 0, 1)").run(id);

    await other.route('**/api/diagnostics?*', (route) => route.fulfill({ json: STATS }));
    await other.route('**/api/moderate', async (route) => {
      const method = route.request().method(), body = route.request().postData() ?? undefined;
      const answer = await (method === 'GET' ? listPlayers : moderate)({ env: { DB: db.DB, STATS_KEY: 'secret' }, request: new Request(`${SITE}/api/moderate`, { method, headers: { Origin: SITE, Authorization: route.request().headers().authorization }, body }) });
      await route.fulfill({ status: answer.status, body: await answer.text() });
    });
    await other.goto('/stats.html');
    await other.fill('#key', 'secret');
    await other.click('#login button');
    const all = other.locator('#world tr'), throwOf = all.filter({ hasNotText: 'Noa' }).locator('td').nth(2);
    await expect(all).toHaveCount(2);
    await expect(throwOf).toContainText('40.0 m');
    await expect(throwOf).toContainText('Before tickets');
    await expect(all.filter({ hasText: 'Noa' })).not.toContainText('Before tickets');
    // The owner always sees the node, but Olympics has none.
    await expect(all.filter({ hasNotText: 'Noa' }).locator('.node')).toHaveText(['28 nm', '28 nm', '28 nm']);
    await expect(throwOf.locator('.node')).toHaveCount(0);
    await other.check('#world-old');
    await expect(all.filter({ hasText: 'Noa' })).toBeHidden();
    await expect(throwOf).toBeVisible();

    await throwOf.getByRole('button', { name: 'Invalidate 40.0 m' }).click();
    await expect(other.locator('#world-message')).toContainText('off the board');
    await expect(all.filter({ hasText: 'Noa' })).toBeHidden(); // The filter stays.
    await page.locator('[name=span][value=all]').check();
    await expect(page.locator('#world-lists')).toContainText('1:40');
    await expect(page.locator('#world-lists')).not.toContainText('40.0 m');
    await throwOf.getByRole('button', { name: 'Restore 40.0 m' }).click();
    await expect(other.locator('#world-message')).toContainText('on the board again');
    await page.locator('[name=span][value=week]').check();
    await page.locator('[name=span][value=all]').check();
    await expect(page.locator('#world-lists')).toContainText('40.0 m');
  });
});

/** Not on the board, with a receipt for a throw. */
async function collected(page: Page, metres: number, key = 'q'.repeat(22), options: object = {}) {
  const receipt = await makeReceipt(TICKET_KEY, await boardId(key), { mode: 'olympics', entry: [metres], node: 0, began: Date.now() - HOUR, seconds: 60, unproven: false });
  await page.addInitScript(([own, options]) => {
    if (sessionStorage.given) return;
    sessionStorage.given = 'yes';
    localStorage['wafer-games.board-own'] = own;
    localStorage['wafer-games.options'] = options;
  }, [JSON.stringify({ key, joined: false, receipts: { olympics: [{ receipt, entry: [metres], at: Date.now() - HOUR, unproven: false }] }, waiting: {}, handed: true }), JSON.stringify(options)]);
}

test('a device that joins the board through a sync link brings its results from before along', async ({ page, other }) => {
  const KEY = 'k'.repeat(22), OWN = 'q'.repeat(22);
  for (const p of [page, other]) await connect(p);
  await joined(page);
  await collected(other, 60.5);
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { (window as any).copied = s; } } }));
  await open(page);
  await expect.poll(() => lines()).toEqual([[31.25, 0]]);
  await page.click('#open-options');
  await page.click('#sync-on');
  await expect(page.locator('#sync-status')).toHaveText('The link is ready.');
  await page.locator('#sync-share').getByRole('button', { name: 'Copy link' }).click();
  await other.goto(`/${new URL(await page.evaluate(() => (window as any).copied as string)).hash}`);
  await loaded(other);
  await other.click('#join-yes');
  await openWorld(other);
  await expect.poll(() => lines()).toEqual([[60.5, 0]]);
  await expect.poll(players).toHaveLength(1);
  expect(sent.filter((m) => m.method === 'DELETE').map((m) => m.body)).toEqual([{ key: OWN, into: KEY }]);
  await expect.poll(() => own(other)).toMatchObject({ key: KEY, joined: true, receipts: {} });

  // Starting over on one device erases what the other one has kept.
  await other.click('#scores-close');
  await other.click('#open-options');
  await other.click('#reset');
  await Promise.all([other.waitForEvent('load'), other.click('#reset-yes')]);
  await loaded(other);
  await expect.poll(players).toEqual([]);
});

test('starting over, opting out and deleting all data erase the receipts', async ({ page }) => {
  await connect(page);
  await collected(page, 60.5);
  await open(page);
  const receipts = async () => Object.keys((await own(page)).receipts), give = async () => {
    const was = await own(page);
    await page.evaluate((o) => { localStorage['wafer-games.board-own'] = JSON.stringify(o); }, { ...was, receipts: { olympics: [{ receipt: 'x', entry: [60.5], at: 5, unproven: false }] } });
    return was.key;
  };
  expect(await receipts()).toEqual(['olympics']);
  await page.click('#open-options');
  await page.click('#reset');
  await Promise.all([page.waitForEvent('load'), page.click('#reset-yes')]);
  await loaded(page);
  expect(await receipts()).toEqual([]);
  expect((await own(page)).key).not.toBe('q'.repeat(22));

  let key = await give();
  await page.click('#open-options');
  await page.uncheck('#on-world');
  await expect.poll(receipts).toEqual([]);
  expect((await own(page)).key).not.toBe(key);

  key = await give();
  await page.route('**/api/diagnostics', (route) => route.fulfill({ status: 204 }));
  await page.click('#erase');
  await Promise.all([page.waitForEvent('load'), page.click('#erase-yes')]);
  await loaded(page);
  expect(await receipts()).toEqual([]);
  expect((await own(page)).key).not.toBe(key);
  expect(sent).toEqual([]);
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
  const row = { id: 'a'.repeat(32), name: '<b>Dana</b>', country: 'IL', hidden: 0, results: [{ mode: 'defense', value: 60, wave: 1, ever: 1, week: 1, unproven: 0, invalid: 0 }], doubts: ['Zombie attack: unusually <i>fast</i>'] };
  await page.route('**/api/diagnostics?*', (route) => route.fulfill({ json: STATS }));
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
  await page.getByRole('button', { name: 'Hide <b>Dana</b>' }).click();
  await expect(page.getByRole('button', { name: 'Show <b>Dana</b>' })).toHaveText('Show');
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
  const best = () => lines().map(([value]) => value);
  for (const p of [page, other]) await connect(p);
  await joined(page);
  await joined(other, OTHER, 60.5);
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { (window as any).copied = s; } } }));
  await open(page);
  await expect.poll(best).toEqual([31.25]);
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
  expect(best()).toEqual([31.25]);
  await other.evaluate(() => (window as any).back());
  await openWorld(other);
  await expect.poll(best).toEqual([60.5]);
  await expect.poll(players).toHaveLength(1);
  expect(sent.filter((m) => m.method === 'DELETE').map((m) => m.body)).toEqual([{ key: OTHER, into: KEY }]);

  // Leaving still erases all of it.
  await other.click('#world-leave');
  await expect.poll(players).toEqual([]);
  expect(best()).toEqual([]);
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

/* ---------- The way to the board ---------- */

const UNBEATEN = { defense: 900_000, night: 3000, olympics: 94 };
/** So many others on the board of this week, all with a result that nobody beats. */
async function rivals(count: number, mode: BoardMode) {
  await onRequestGet({ env: { DB: db.DB }, request: new Request(`${SITE}/api/board?span=week`) } as any); // Makes the tables.
  db.sqlite.exec('DELETE FROM board; DELETE FROM board_players');
  for (let i = 0; i < count; i++) {
    const id = `rival${i}`;
    db.sqlite.prepare("INSERT INTO board_players (id, name, country, hidden, day) VALUES (?, 'WWWWWWWWWWWWWWWW', 'IL', 0, ?)").run(id, Math.floor(Date.now() / 86_400_000));
    db.sqlite.prepare('INSERT INTO board (player, mode, week, value, wave, at) VALUES (?, ?, ?, ?, 9, 1)').run(id, mode === 'defense' ? 'defense-2' : mode, weekOf(Date.now()), UNBEATEN[mode]);
  }
}
const words = (page: Page, panel = '#lot') => page.locator(`${panel}-invite > p`);
async function lot(page: Page) {
  await play(page, 'olympics', '#lot', 600);
  await expect(page.locator('#lot')).toBeVisible();
}
/** Has these options, and a best throw that no lot beats. */
const veteran = (page: Page, options: object = {}) => page.addInitScript((options) => {
  localStorage['wafer-games.best'] ??= '95';
  localStorage['wafer-games.options'] ??= options;
}, JSON.stringify(options));
/** The list was asked for, and what follows from it is on the page. */
async function listed(page: Page, then: () => Promise<unknown>) {
  const answer = page.waitForResponse('**/api/board?span=week');
  await then();
  await (await answer).finished();
}

test('one click on the menu leads to the World board of this week', async ({ page }) => {
  await connect(page);
  await rivals(1, 'olympics');
  const lists: string[] = [];
  page.on('request', (r) => { if (r.url().includes('api/board')) lists.push(r.url()); });
  await open(page);
  expect(lists).toEqual([]);
  await page.click('#open-world');
  await expect(page.locator('#tab-world')).toHaveAttribute('aria-selected', 'true');
  await expect(shown(page)).toHaveCount(1);
  await page.locator('[name=span][value=all]').check();
  await expect(shown(page)).toHaveCount(0);
  await page.click('#scores-close');

  await page.click('#open-scores');
  await expect(page.locator('#scores-best')).toBeVisible();
  await expect(page.locator('#scores-world')).toBeHidden();
  await page.click('#scores-close');
  await page.focus('#open-world');
  await page.keyboard.press('Enter');
  await expect(page.locator('[name=span][value=week]')).toBeChecked();
  await expect(shown(page)).toHaveCount(1);
});

test('after a run the player hears of the place in the world, and joins right there', async ({ page }) => {
  await connect(page);
  await rivals(3, 'defense');
  await open(page);
  await page.click('#play-defense');
  await play(page, 'game', '#over', 900);
  await expect(page.locator('#over')).toBeVisible();
  await expect(words(page, '#over')).toHaveText('You are 4th in the world this week! Show the world your result.');
  expect(sent).toEqual([]);

  // All with the keyboard. Escape closes the form, not the game.
  const invite = page.locator('#over-invite'), name = invite.getByLabel('Nickname');
  await invite.getByRole('button', { name: 'Show the world' }).press('Enter');
  await expect(name).toBeFocused();
  await expect(invite.locator('a')).toHaveAttribute('href', 'privacy.html');
  await page.keyboard.press('Escape');
  await expect(page.locator('#menu')).toBeHidden();
  await expect(invite.locator('form')).toBeHidden();
  await expect(invite.getByRole('button', { name: 'Show the world' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Shit');
  await page.keyboard.press('Enter');
  await expect(invite).toContainText('did not pass inspection');
  await expect(name).toBeFocused();
  expect(sent).toEqual([]);
  await name.fill('  Dana ');
  await invite.getByLabel('Country flag').selectOption('IL');
  await name.press('Enter');
  await expect(words(page, '#over')).toHaveText('You are on the board: 4th this week.');
  await expect(words(page, '#over')).toBeFocused();
  await expect(invite.locator('form')).toBeHidden();
  expect(players()).toContainEqual({ name: 'Dana', country: 'IL' });
  await expect(page.locator('#again')).toBeInViewport();

  await page.click('#again');
  await page.click('#pause');
  await expect(page.locator('#menu-name')).toHaveText('Dana');
  await page.click('#open-options');
  await expect(page.locator('#name')).toHaveValue('Dana');
  await expect(page.locator('#on-world')).toBeChecked();
});

test('after a night an empty nickname gives a made-up one, and who has joined is not asked again', async ({ page }) => {
  await connect(page);
  await page.addInitScript(() => { localStorage['wafer-games.achievements-2'] ??= '{"done":["owner"],"bonks":0}'; localStorage['wafer-games.night-told'] ??= '1'; });
  await open(page, { ram: 5, owned: ['servo1'] });
  await page.click('#play-defense');
  await page.click('#night-run');
  await play(page, 'game', '#over', 900);
  await expect(words(page, '#over')).toHaveText('You are 1st in the world this week! Show the world your result.');
  await page.locator('#over-invite > button').click();
  await page.locator('#over-invite [type=submit]').click();
  await expect(words(page, '#over')).toHaveText('You are on the board: 1st this week.');
  expect(players()).toEqual([{ name: expect.stringMatching(/^[A-Z][a-z]+-\d{4}$/), country: '' }]);

  await page.click('#again');
  await page.click('#night-run');
  await play(page, 'game', '#over', 900);
  await expect(page.locator('#over')).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage['wafer-games.board-2']).waiting)).toEqual({});
  await expect(page.locator('#over-invite')).toBeHidden();
});

test('behind the first 20 a best throw is praised, and any other gets one line', async ({ page, other }) => {
  await rivals(20, 'olympics');
  for (const p of [page, other]) await connect(p);
  await veteran(other);
  for (const [p, text] of [[page, 'Your farthest throw yet! Show the world your result.'], [other, 'Show the world your result.']] as const) {
    await open(p);
    await p.click('#play-olympics');
    await listed(p, () => lot(p));
    await expect(words(p)).toHaveText(text);
  }
  // Joining there gives no place that the list does not show.
  await page.locator('#lot-invite > button').click();
  await page.locator('#lot-invite [type=submit]').click();
  await expect(words(page)).toHaveText('You are on the board.');
});

test('whoever has opted out is asked only for a place among the first 20, and can join there', async ({ page }) => {
  await connect(page);
  await rivals(20, 'olympics');
  await veteran(page, { board: '', name: 'Dana', times: { board: 5, name: 5 } });
  await open(page);
  await page.click('#play-olympics');
  await listed(page, () => lot(page));
  await expect(page.locator('#lot-invite')).toBeHidden();
  await rivals(19, 'olympics');
  await page.click('#next-lot');
  await lot(page);
  await expect(words(page)).toHaveText('You are 20th in the world this week! Show the world your result.');
  expect(sent).toEqual([]);
  await page.locator('#lot-invite > button').click();
  await expect(page.locator('#lot-invite').getByLabel('Nickname')).toHaveValue('Dana');
  await page.locator('#lot-invite [type=submit]').click();
  await expect(words(page)).toHaveText('You are on the board: 20th this week.');
});

test('nobody is asked while cheating', async ({ page }) => {
  await connect(page);
  await page.addInitScript(() => { localStorage['wafer-games.cheat'] = 'upgrades'; });
  await open(page);
  await page.click('#play-olympics');
  await lot(page);
  await page.waitForTimeout(500);
  await expect(page.locator('#lot-invite')).toBeHidden();
  expect(asked).toEqual([]);
});

test('without a receipt or a list no place is promised, and offline the player hears that joining is not sent yet', async ({ page }) => {
  page.removeAllListeners('console'); // It logs the failures.
  await connect(page);
  let tickets = false, lists = 0;
  await page.route('**/api/ticket', (route) => (tickets ? route.fallback() : route.abort()));
  await page.route('**/api/board*', (route) => { lists++; return route.abort(); });
  await open(page);
  await page.click('#play-olympics');
  await lot(page);
  await expect(page.locator('#lot-board')).toContainText('cannot count there if you join');
  await expect(words(page)).toHaveText('Show the world your results.');
  expect(lists).toBe(0);

  tickets = true;
  await page.evaluate(() => localStorage.setItem('wafer-games.best', '0.1'));
  await page.click('#next-lot');
  await lot(page);
  await expect.poll(() => lists).toBe(1);
  await expect(page.locator('#lot-board')).toBeEmpty();
  await expect(words(page)).toContainText('Show the world your result.');
  await expect(words(page)).not.toContainText('in the world');
  await page.locator('#lot-invite > button').click();
  await page.locator('#lot-invite [type=submit]').click();
  await expect(words(page)).toHaveText('Not sent yet. The game tries again after your next run.');
});

for (const [width, height] of [[1280, 720], [390, 844], [844, 390]]) test(`the invitation leaves the next lot within reach at ${width}x${height}`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await connect(page);
  await rivals(17, 'olympics');
  await veteran(page, { name: 'WWWWWWWWWWWWWWWW', country: 'IL', times: { name: 5, country: 5 } });
  let answer = () => {};
  const held = new Promise<void>((done) => { answer = done; });
  await page.route('**/api/board?*', async (route) => { await held; await route.fallback(); });
  await open(page);
  await page.click('#play-olympics');
  await lot(page);
  await expect(words(page)).toHaveText('Show the world your result.');
  const next = async () => (await page.locator('#next-lot').boundingBox())!, before = await next();
  answer();
  await expect(words(page)).toContainText('You are 18th');
  // A tap that was aimed at its middle still hits it.
  expect(Math.abs((await next()).y - before.y)).toBeLessThan(before.height / 2);
  const over = () => page.evaluate(() => { const p = document.getElementById('lot')!; return [p.scrollWidth - p.clientWidth, p.scrollHeight - p.clientHeight]; });
  expect(await over()).toEqual([0, 0]);
  await page.locator('#lot-invite > button').click();
  expect((await over())[0]).toBe(0);
  await expect(page.locator('#next-lot')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#lot-invite [type=submit]')).toBeInViewport({ ratio: 1 });
});

/* ---------- Technology nodes ---------- */

/** Two results of others in each mode, the better one from the next node. */
async function mixed() {
  await rivals(0, 'olympics');
  for (const [i, node] of [[0, 1], [1, 0]]) {
    db.sqlite.prepare("INSERT INTO board_players (id, name, country, hidden, day) VALUES (?, 'WWWWWWWWWWWWWWWW', 'IL', 0, ?)").run(`other${i}`, Math.floor(Date.now() / 86_400_000));
    for (const [mode, value, wave] of [['defense-2', 148_200 - i, 45], ['night', 3599 - i, 9999], ['olympics', 89.3 - i, 0]] as const) for (const week of [0, weekOf(Date.now())]) {
      db.sqlite.prepare('INSERT INTO board (player, mode, week, value, wave, at, node) VALUES (?, ?, ?, ?, ?, 1, ?)').run(`other${i}`, mode, week, value, wave, mode === 'olympics' ? 0 : node);
    }
  }
}
/** Has got so far on the first node. */
const reached = (page: Page, wave: number) => page.addInitScript((wave) => { localStorage['wafer-games.progress-3'] ??= JSON.stringify({ ram: 5, owned: ['servo1'], stock: {}, wave }); }, wave);

test('the World board shows no node to those who do not know them yet', async ({ page }) => {
  await connect(page);
  await mixed();
  await reached(page, 20);
  await open(page);
  await page.click('#open-world');
  await expect(shown(page)).toHaveCount(6);
  await expect(page.locator('#world-lists .node')).toHaveCount(0);
  await expect(page.locator('#scores')).not.toContainText(/\bnm\b/);
});

for (const [width, height] of [[1280, 720], [390, 844], [360, 640], [844, 390]]) test(`the World board shows the node of each result at ${width}x${height}`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await connect(page);
  await mixed();
  await reached(page, 21);
  await open(page);
  await page.click('#open-world');
  const chips = (list: string) => page.getByRole('table', { name: `${list}, world` }).locator('.node');
  await expect(chips('Zombie attack')).toHaveText(['14 nm', '28 nm']);
  await expect(chips('Night Shift')).toHaveText(['14 nm', '28 nm']);
  await expect(chips('Olympics')).toHaveCount(0);
  expect(await page.evaluate(() => { const d = document.getElementById('scores')!; return d.scrollWidth - d.clientWidth; })).toBe(0);
  for (const cell of await page.locator('#world-lists tbody td:nth-child(2)').all()) expect((await cell.boundingBox())!.width, 'room for the name').toBeGreaterThan(90);
  // White on the colour of the node, as easy to read as small text has to be.
  const colours = await chips('Night Shift').evaluateAll((all) => all.map((e) => getComputedStyle(e).backgroundColor));
  expect(colours).toEqual(['rgb(122, 79, 201)', 'rgb(43, 119, 207)']);
  for (const colour of colours) {
    const [r, g, b] = colour.match(/\d+/g)!.map((n) => { const c = Number(n) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    expect(1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05), colour).toBeGreaterThanOrEqual(4.5);
  }
});

test('a night keeps the node on which it was played, also when the player joins later from another one', async ({ page }) => {
  await connect(page);
  await page.addInitScript(() => {
    localStorage['wafer-games.achievements-2'] ??= '{"done":["owner"],"bonks":0}';
    localStorage['wafer-games.night-told'] ??= '1';
    localStorage['wafer-games.progress-3'] ??= JSON.stringify({ ram: 5, owned: ['n1-port1', 'n1-servo1'], stock: {} });
  });
  await open(page);
  await page.click('#play-defense');
  await page.click('#night-run');
  await play(page, 'game', '#over', 900);
  await expect.poll(async () => Object.keys((await own(page)).receipts)).toEqual(['night']);
  expect(asked.map((a) => [a.mode, a.node])).toEqual([['night', 1]]);
  await page.click('#again');
  await page.click('#pause');
  await page.evaluate(() => (window as any).game.progress.restart());
  expect(await page.evaluate(() => (window as any).game.progress.node)).toBe(0);
  await join(page);
  await expect(shown(page)).toHaveCount(1);
  await expect(page.locator('#world-lists .node')).toHaveText('14 nm');
  expect(db.sqlite.prepare('SELECT DISTINCT mode, node FROM board').all().map((r) => ({ ...r }))).toEqual([{ mode: 'night', node: 1 }]);

  // On the board already, the node goes along with the ticket.
  await page.click('#scores-close');
  await page.click('#resume');
  await page.click('#night-run');
  // One is bonked before the clock is moved on, as a night without any does not count.
  await expect.poll(async () => { await play(page, 'game', '#over', 1); return (await state(page)).kills; }, { intervals: [0] }).toBeGreaterThan(0);
  await page.evaluate(() => { (window as any).game.lasted = 100; });
  await play(page, 'game', '#over', 900);
  await expect.poll(() => sent.at(-1)!.body.result?.node).toBe(0);
});
