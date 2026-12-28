import { expect, test } from '@playwright/test';
import type { DatabaseSync } from 'node:sqlite';
import { onRequestDelete, onRequestGet, onRequestPost } from '../../functions/api/board';
import { onRequestGet as listPlayers, onRequestPost as moderate } from '../../functions/api/moderate';
import { onRequestPost as askReceipt } from '../../functions/api/receipt';
import { onRequestPost as askTicket } from '../../functions/api/ticket';
import { DAY, makeReceipt, makeTicket, SITE } from '../../functions/shared';
import { bossPlan, isBossWave, NODES, wavePlan } from '../../src/balance';
import { acceptCountry, COUNTRIES, flagOf } from '../../src/countries';
import { nameProblem } from '../../src/names';
import { aliasOf, beats, boardId, type BoardMode, doubts, keepers, OLD_UNTIL, possible, quickest, RELEASE, TICKETS_SINCE, weekOf } from '../../src/world';
import { database } from './d1';

/* The World board: what it accepts, what it shows, and that everything can be taken off it again. */

let sqlite: DatabaseSync, DB: any;
test.beforeEach(() => { ({ sqlite, DB } = database()); });
test.afterEach(() => sqlite.close());

const A = 'a'.repeat(22), B = 'b'.repeat(22), week = weekOf(Date.now());
const TICKET_KEY = 'signs tickets', HOUR = 3_600_000;
const send = (body: object, headers: Record<string, string> = { Origin: SITE }, env: object = { DB, TICKET_KEY }) =>
  onRequestPost({ env, request: new Request(`${SITE}/api/board`, { method: 'POST', headers, body: JSON.stringify(body) }) });
/** A result that was begun an hour ago, unless `began` says otherwise. */
async function post({ mode = 'olympics', entry = [30], began = Date.now() - HOUR, node, ...part }: { mode?: BoardMode; entry?: unknown; began?: number; node?: unknown; key?: string; name?: string; country?: string; early?: unknown } = {}, headers?: Record<string, string>, env?: object) {
  const ticket = await makeTicket(TICKET_KEY, mode, await boardId(part.key ?? A), began);
  return send({ key: A, name: 'Dana', country: 'IL', result: { mode, entry, ticket, node, release: RELEASE }, ...part }, headers, env);
}
const leave = (key: unknown, headers: Record<string, string> = { Origin: SITE }) => onRequestDelete({ env: { DB }, request: new Request(`${SITE}/api/board`, { method: 'DELETE', headers, body: JSON.stringify({ key }) }) });
const read = async (span = 'week') => (await onRequestGet({ env: { DB }, request: new Request(`${SITE}/api/board?span=${span}`) })).json();
const count = (table: string) => Number(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n);
const bonkedBefore = (wave: number) => Array.from({ length: wave - 1 }, (_, i) => wavePlan(i + 1, true).count + (isBossWave(i + 1) ? 1 : 0)).reduce((a, b) => a + b, 0);

test('only results that the game can give are accepted', () => {
  expect(possible('defense', [60, 1, 3])).toBe(true);
  for (const wave of [2, 11, 26, 61]) {
    const kills = bonkedBefore(wave);
    expect(possible('defense', [kills * 20, wave, kills]), `wave ${wave}`).toBe(true);
    expect(possible('defense', [kills * 20, wave, kills - 1]), 'an earlier wave was not cleared').toBe(false);
    expect(possible('defense', [kills * 9, wave, kills]), 'less than each zombie gives').toBe(false);
    expect(possible('defense', [kills * 2000, wave, kills])).toBe(false);
    expect(possible('defense', [kills * 60, wave, kills * 9])).toBe(false);
  }
  for (const odd of [null, 'x', [], [1e9, 5, 40], [100, 1.5, 4], [100, 101, 1e6], [NaN, 1, 3], [60, 1], [60, 1, 3, 4], ['60', 1, 3]]) expect(possible('defense', odd), String(odd)).toBe(false);
  expect(possible('olympics', [89.3])).toBe(true);
  for (const odd of [[0], [-1], [95.1], [Infinity], [20, 1], 20]) expect(possible('olympics', odd), String(odd)).toBe(false);
});

test('only nights that the game can give are accepted', () => {
  // Seconds and zombies of scripted nights, from none of the upgrades to all of them.
  for (const [seconds, kills] of [[10, 1], [48, 18], [84, 30], [132, 56], [230, 146], [312, 247], [384, 330], [516, 625], [620, 827], [762, 1421]]) {
    expect(possible('night', [seconds, kills]), `${seconds} s`).toBe(true);
    expect(doubts('night', [seconds, kills], seconds + 5), `${seconds} s`).toEqual([]);
    expect(quickest('night', [seconds, kills])).toBe(seconds);
    expect(possible('night', [seconds, kills * 5 + 50])).toBe(false);
  }
  expect(possible('night', [600, 20]), 'far too few for its length').toBe(false);
  for (const odd of [null, [], [60], [60, 10, 1], [60.5, 10], [60, 0], [0, 0], [-5, 1], [3601, 9000], [Infinity, 9], ['60', 9]]) expect(possible('night', odd), String(odd)).toBe(false);
  expect(doubts('night', [1000, 2000], 1000)).toEqual(['longer than 15 minutes']);
  expect(doubts('night', [600, 1300], null)).toEqual(['too many zombies for its time']);
});

test('the zombies decide between two nights of the same length', async () => {
  const nights = async (span = 'all') => (await read(span) as any).night.map((r: any) => [r.name, r.value, r.wave]);
  await post({ mode: 'night', entry: [100, 40] });
  await post({ key: B, name: 'Noa', mode: 'night', entry: [100, 45] });
  expect(await nights()).toEqual([['Noa', 100, 45], ['Dana', 100, 40]]);
  await post({ mode: 'night', entry: [100, 39] });
  await post({ mode: 'night', entry: [99, 50] });
  expect(await nights('week')).toEqual([['Noa', 100, 45], ['Dana', 100, 40]]);
  await post({ mode: 'night', entry: [100, 46] });
  expect(await nights()).toEqual([['Dana', 100, 46], ['Noa', 100, 45]]);
  for (const [a, b, better] of [[[100, 46], [100, 45], true], [[100, 45], [100, 45], false], [[99, 90], [100, 1], false]] as const) expect(beats('night', [...a], [...b])).toBe(better);
  // In the other modes the first one stays.
  expect(beats('defense', [100, 9, 9], [100, 1, 1])).toBe(false);
  // It arrives with the ticket of a night, no sooner than it lasts, and only from this release.
  expect((await post({ mode: 'night', entry: [600, 700], began: Date.now() - 300_000 })).status).toBe(400);
  const at = Date.now() - HOUR, id = await boardId(A), result = { mode: 'night', entry: [200, 90], ticket: await makeTicket(TICKET_KEY, 'night', id, at) };
  expect((await send({ key: A, name: 'Dana', country: 'IL', result })).status).toBe(400);
  expect((await send({ key: A, name: 'Dana', country: 'IL', result: { ...result, release: RELEASE, ticket: await makeTicket(TICKET_KEY, 'defense', id, at) } })).status).toBe(400);
  expect((await send({ key: A, name: 'Dana', country: 'IL', result: { ...result, release: RELEASE } })).status).toBe(204);
});

test('weeks start on Monday', () => {
  const at = (s: string) => weekOf(Date.parse(s));
  expect(at('2026-12-28T00:00Z')).toBe(at('2026-12-27T23:59Z') + 1);
  expect(at('2027-01-03T23:59Z')).toBe(at('2026-12-28T00:00Z'));
});

test('a result takes at least the time in which its zombies walk in', () => {
  expect(quickest('defense', [60, 1, 3])).toBe(0);
  for (const wave of [2, 10, 20, 30]) expect(quickest('defense', [1, wave + 1, 1])).toBeGreaterThan(quickest('defense', [1, wave, 1]) + 3);
  // Far below what real runs take: 1 to 3 minutes for a first one, about 23 for the longest.
  expect(quickest('defense', [1, 5, 1])).toBeLessThan(90);
  expect(quickest('defense', [1, 26, 1])).toBeGreaterThan(500);
  expect(quickest('defense', [1, 26, 1])).toBeLessThan(900);
  expect(quickest('olympics', [89])).toBeLessThan(5);
});

test('the best of a player is shown, by week and of all time, with no id or key', async () => {
  expect(await read()).toEqual({ defense: [], night: [], olympics: [] });
  expect((await post()).status).toBe(204);
  await post({ entry: [12] }); // Nothing better.
  await post({ key: B, name: '', country: '', entry: [40.5] });
  await post({ mode: 'defense', entry: [60, 1, 3] });
  const alias = aliasOf(await boardId(B));
  expect(nameProblem(alias)).toBe('');
  const all = { defense: [{ name: 'Dana', country: 'IL', value: 60, wave: 1, early: 0, node: 0 }], night: [], olympics: [{ name: alias, country: '', value: 40.5, wave: 0, early: 0, node: 0 }, { name: 'Dana', country: 'IL', value: 30, wave: 0, early: 0, node: 0 }] };
  expect(await read('all')).toEqual(all);
  expect((await send({ key: A, name: 'Dana K', country: 'FR', result: null })).status).toBe(204); // A new name counts for all of the player's results.
  expect((await read('all') as any).defense[0]).toMatchObject({ name: 'Dana K', country: 'FR' });
  expect(JSON.stringify(sqlite.prepare('SELECT * FROM board_players').all())).not.toContain(A);
});

test('a result counts for the week in which it was begun', async () => {
  await post({ began: Date.now() });
  expect((await read() as any).olympics).toHaveLength(1);
  // The turn of the week is up to 7 days away, but a ticket is good for 2, so the clock is set to a Monday.
  const real = Date.now, monday = Date.parse('2027-01-04T01:00Z');
  try {
    Date.now = () => monday;
    expect((await post({ key: B, name: 'Noa', began: monday - 2 * HOUR })).status).toBe(204);
    expect(await read()).toEqual({ defense: [], night: [], olympics: [] });
    expect((await read('all') as any).olympics).toHaveLength(2);
  } finally { Date.now = real; }
});

test('a name without a result puts nobody on the board', async () => {
  expect((await send({ key: A, name: 'Dana', country: 'IL', result: null })).status).toBe(204);
  expect(count('board_players')).toBe(0);
});

test('results without a ticket of their own, or faster than the game, are refused', async () => {
  const id = await boardId(A), began = Date.now() - HOUR, good = await makeTicket(TICKET_KEY, 'olympics', id, began);
  const result = (ticket: unknown, mode = 'olympics', entry: unknown = [30]) => send({ key: A, name: 'Dana', country: 'IL', result: { mode, entry, ticket } });
  for (const [what, ticket] of Object.entries({
    none: undefined, number: 7, unsigned: String(began), 'made up': `${began}.${'0'.repeat(64)}`, 'with an earlier time': good.replace(String(began), String(began - HOUR)),
    'of another key': await makeTicket('other', 'olympics', id, began), 'of another player': await makeTicket(TICKET_KEY, 'olympics', await boardId(B), began),
    'of another mode': await makeTicket(TICKET_KEY, 'defense', id, began), old: await makeTicket(TICKET_KEY, 'olympics', id, Date.now() - 3 * DAY),
  })) expect((await result(ticket)).status, what).toBe(400);
  const kills = bonkedBefore(20), entry = [kills * 20, 20, kills], least = Math.ceil(quickest('defense', entry) * 1000);
  expect((await post({ mode: 'defense', entry, began: Date.now() - Math.ceil(least / 2) })).status).toBe(400);
  expect(sqlite.prepare('SELECT name FROM sqlite_master').all()).toEqual([]);
  expect((await post({ mode: 'defense', entry, began: Date.now() - least })).status).toBe(204);
  expect((await result(good)).status).toBe(204);
});

test('a ticket is given for a player and a mode, and holds the time', async () => {
  const ask = (body: unknown, headers: Record<string, string> = { Origin: SITE }, env: object = { TICKET_KEY }) =>
    askTicket({ env, request: new Request(`${SITE}/api/ticket`, { method: 'POST', headers, body: JSON.stringify(body) }) });
  const { ticket } = await (await ask({ key: A, mode: 'olympics' })).json();
  expect(Math.abs(Date.now() - parseInt(ticket))).toBeLessThan(5000);
  expect((await send({ key: A, name: 'Dana', country: 'IL', result: { mode: 'olympics', entry: [30], ticket } })).status).toBe(204);
  expect((await ask({ key: A, mode: 'olympics' }, {})).status).toBe(403);
  expect((await ask({ key: A, mode: 'olympics' }, undefined, {})).status).toBe(503);
  for (const body of [null, {}, { key: 'short', mode: 'olympics' }, { key: 7, mode: 'olympics' }, { key: A, mode: 'practice' }, { key: A }]) expect((await ask(body)).status, JSON.stringify(body)).toBe(400);
  expect((await ask({ key: A, mode: 'olympics', more: 'x'.repeat(100) })).status).toBe(413);
});

test('hostile requests are refused and write nothing', async () => {
  expect((await post({}, {})).status).toBe(403);
  expect((await post({}, { Origin: 'https://evil.example' })).status).toBe(403);
  expect((await post({}, undefined, {})).status).toBe(503);
  expect((await post({}, undefined, { DB })).status).toBe(503);
  const ticket = await makeTicket(TICKET_KEY, 'olympics', await boardId(A), Date.now() - HOUR), result = { mode: 'olympics', entry: [30], ticket };
  for (const part of [{ key: 'short' }, { key: 7 }, { name: 'Shit' }, { name: '<b>x</b>' }, { name: 'Dana ' }, { name: null }, { name: 'D'.repeat(17) }, { country: 'il' }, { country: 'XX' }, { country: 3 },
    { result: undefined }, { result: 7 }, { result: [] }, { result: { ...result, mode: 'practice' } }, { result: { ...result, entry: [500] } }, { result: { ...result, entry: null } }, { result: { ...result, entry: ['30'] } }])
    expect((await send({ key: A, name: 'Dana', country: 'IL', result, ...part })).status, JSON.stringify(part)).toBe(400);
  expect((await send({ key: A, name: 'Dana', country: 'IL', result, more: 'x'.repeat(600) })).status).toBe(413);
  expect((await leave('short')).status).toBe(400);
  expect((await leave(A, {})).status).toBe(403);
  expect(sqlite.prepare('SELECT name FROM sqlite_master').all()).toEqual([]);
});

test('the Early Adopter badge is shown, stays, and moves along to a linked device', async () => {
  const early = async () => (await read('all') as any).olympics.map((r: any) => [r.name, r.early]);
  await post({ entry: [30], early: 1 });
  await post({ key: B, name: 'Noa', entry: [20] });
  expect(await early()).toEqual([['Dana', 1], ['Noa', 0]]);
  await send({ key: A, name: 'Dana', country: 'IL', result: null }); // From an old version left open.
  expect((await early())[0]).toEqual(['Dana', 1]);
  await onRequestDelete({ env: { DB }, request: new Request(`${SITE}/api/board`, { method: 'DELETE', headers: { Origin: SITE }, body: JSON.stringify({ key: A, into: B }) }) });
  expect(await early()).toEqual([['Noa', 1]]);
  for (const odd of ['yes', true, 3, null]) expect((await post({ early: odd })).status, String(odd)).toBe(400);
});

test('the zombies of the first release are not shown, and an old version cannot add to those of the second', async () => {
  await post({ entry: [30] });
  sqlite.prepare("INSERT INTO board (player, mode, week, value, wave, at) VALUES (?, 'defense', 0, 148200, 30, 1)").run(await boardId(A));
  expect((await read('all') as any).defense).toEqual([]);
  const ticket = await makeTicket(TICKET_KEY, 'defense', await boardId(A), Date.now() - HOUR), result = { mode: 'defense', entry: [60, 1, 3], ticket };
  expect((await send({ key: A, name: 'Dana', country: 'IL', result })).status).toBe(400);
  expect((await send({ key: A, name: 'Dana', country: 'IL', result: { ...result, release: RELEASE } })).status).toBe(204);
  expect((await read('all') as any).defense).toMatchObject([{ value: 60 }]);
  expect((await read('all') as any).olympics).toHaveLength(1);
});

test('a board from before the badge gets its column, and keeps its players', async () => {
  await post();
  sqlite.exec('ALTER TABLE board_players DROP COLUMN early');
  expect((await read('all') as any).olympics).toEqual([{ name: 'Dana', country: 'IL', value: 30, wave: 0, early: 0, node: 0 }]);
  sqlite.exec('ALTER TABLE board_players DROP COLUMN early');
  expect((await post({ entry: [31], early: 1 })).status).toBe(204);
  expect((await read('all') as any).olympics).toEqual([{ name: 'Dana', country: 'IL', value: 31, wave: 0, early: 1, node: 0 }]);
});

test('leaving erases everything of that player and of nobody else', async () => {
  await post();
  await post({ mode: 'defense', entry: [60, 1, 3] });
  await post({ key: B, name: 'Noa' });
  expect((await leave(A)).status).toBe(204);
  expect(await read('all')).toEqual({ defense: [], night: [], olympics: [{ name: 'Noa', country: 'IL', value: 30, wave: 0, early: 0, node: 0 }] });
  expect([count('board_players'), count('board')]).toEqual([1, 2]);
  expect((await leave(A)).status).toBe(204); // Another synced device says so too.
});

test('the results of a linked device go to the key it takes over, the better ones win', async () => {
  const move = (key: unknown, into: unknown, headers: Record<string, string> = { Origin: SITE }) =>
    onRequestDelete({ env: { DB }, request: new Request(`${SITE}/api/board`, { method: 'DELETE', headers, body: JSON.stringify({ key, into }) }) });
  await post({ entry: [30] });
  await post({ mode: 'defense', entry: [60, 1, 3] });
  await post({ key: B, name: 'Noa', entry: [50] });
  const both = { defense: [{ name: 'Dana', country: 'IL', value: 60, wave: 1, early: 0, node: 0 }], night: [], olympics: [{ name: 'Dana', country: 'IL', value: 50, wave: 0, early: 0, node: 0 }] };
  expect((await move(B, A)).status).toBe(204);
  for (const span of ['week', 'all']) expect(await read(span)).toEqual(both);
  expect((await move(B, A)).status).toBe(204); // The answer got lost, so it is asked again.
  expect(await read('all')).toEqual(both);
  // The better ones also stay when they are at the other end already, or when nothing is there.
  await post({ key: B, name: 'Noa', entry: [20] });
  await move(B, A);
  expect(await read('all')).toEqual(both);
  await move(A, B);
  expect(await read('all')).toEqual(both);
  expect([count('board_players'), count('board')]).toEqual([1, 4]);

  for (const into of [null, 7, '', 'short', B]) expect((await move(B, into)).status, String(into)).toBe(400);
  expect((await move(B, A, {})).status).toBe(403);
  sqlite.exec("UPDATE limits SET n = 30 WHERE name = 'board-move'");
  expect((await move(B, A)).status).toBe(429);
  expect(await read('all')).toEqual(both);
  sqlite.exec("UPDATE limits SET n = 0 WHERE name = 'board-move'; UPDATE board_players SET hidden = 1");
  await post({ entry: [10] });
  await move(B, A);
  expect(await read('all')).toEqual({ defense: [], night: [], olympics: [] }); // Hidden by the owner, and stays so.
});

test('old weeks and players who are gone are erased', async () => {
  await post();
  await post({ key: B, name: 'Noa' });
  sqlite.exec(`UPDATE board SET week = ${week - 2} WHERE week > 0; UPDATE board_players SET day = day - 366 WHERE name = 'Noa'; UPDATE limits SET day = day - 1`);
  await post();
  expect(await read('all')).toMatchObject({ olympics: [{ name: 'Dana' }] });
  expect([count('board_players'), count('board')]).toEqual([1, 2]);
});

test('a day takes a limited number of results, but leaving always works', async () => {
  await post();
  sqlite.exec("UPDATE limits SET n = 700 WHERE name = 'board'");
  expect((await post({ entry: [50] })).status).toBe(429);
  expect((await leave(A)).status).toBe(204);
  expect(count('board')).toBe(0);
  expect(sqlite.prepare("SELECT day FROM limits WHERE name = 'board'").get()!.day).toBe(Math.floor(Date.now() / DAY));
});

test('the owner hides a player, who stays hidden, and nobody else can', async () => {
  await post();
  const env = { DB, STATS_KEY: 'secret' }, owner = { Authorization: 'Bearer secret', Origin: SITE };
  const list = (headers: Record<string, string>) => listPlayers({ env, request: new Request(`${SITE}/api/moderate`, { headers }) });
  const hide = (body: object, headers: Record<string, string> = owner) => moderate({ env, request: new Request(`${SITE}/api/moderate`, { method: 'POST', headers, body: JSON.stringify(body) }) });
  expect((await list({})).status).toBe(401);
  expect((await list({ Authorization: 'Bearer wrong' })).status).toBe(401);
  const { players: [{ id, ...rest }] } = await (await list(owner)).json();
  expect(rest).toEqual({ name: 'Dana', country: 'IL', hidden: 0, score: null, nights: null, metres: 30, doubts: [], results: [{ mode: 'olympics', value: 30, wave: 0, node: 0, ever: 1, week: 1, unproven: 0, invalid: 0 }] });
  expect((await hide({ id, hidden: true }, { Origin: SITE })).status).toBe(401);
  expect((await hide({ id: "' OR 1=1", hidden: true })).status).toBe(400);
  expect((await hide({ id, hidden: true })).status).toBe(204);
  await post({ entry: [50] });
  expect(await read('all')).toEqual({ defense: [], night: [], olympics: [] });
  await hide({ id, hidden: false });
  expect((await read('all') as any).olympics).toHaveLength(1);
});

test('what scripted players reached does not look forged, and what is just within the limits does', () => {
  // Score, wave and seconds of runs without upgrades and with all of them, some with every weapon.
  for (const [score, wave, seconds] of [[83, 2, 26], [345, 4, 70], [940, 6, 153], [1188, 6, 134], [4178, 9, 248], [13756, 15, 501], [26641, 21, 781], [31817, 25, 1054], [37519, 25, 1063]]) {
    expect(doubts('defense', [score, wave, 1], seconds), `wave ${wave}`).toEqual([]);
    expect(doubts('defense', [score, wave, 1], null)).toEqual([]);
    expect(doubts('defense', [score, wave, 1], quickest('defense', [score, wave, 1]) + 1)).toEqual(['unusually fast']);
  }
  expect(doubts('defense', [31817 * 3, 25, 1], 1054)).toEqual(['too many points for its wave']);
  expect(doubts('defense', [40000, 32, 1], 3000)).toEqual(['past wave 31']);
  for (const seconds of [6, 60, null]) expect(doubts('olympics', [87.4], seconds)).toEqual([]);
  expect(doubts('olympics', [94.9], 3)).toEqual(['farther than any known throw', 'unusually fast']);
});

test('a result from a later node is judged by the zombies and the points of that node', () => {
  const [, { score: times }] = NODES;
  /** Everyone of all waves up to this one, with those whom the bosses call in. */
  const all = (wave: number, node: number) => Array.from({ length: wave }, (_, i) => i + 1).reduce((sum, n) => sum + wavePlan(n, false, node).count + (isBossWave(n) ? 1 + 2 * bossPlan(n).calls : 0), 0);
  // Real and scripted runs of the first node, with twice the points on the next.
  for (const [score, wave, seconds] of [[83, 2, 26], [4178, 9, 248], [31817, 25, 1054]]) {
    const kills = bonkedBefore(wave) + 1;
    expect(possible('defense', [score * times, wave, kills], 1), `wave ${wave}`).toBe(true);
    expect(doubts('defense', [score * times, wave, kills], seconds, 1), `wave ${wave}`).toEqual([]);
  }
  for (const wave of [10, 31, 45]) {
    const kills = all(wave, 1);
    expect(kills).toBeGreaterThan(all(wave, 0));
    expect(possible('defense', [kills * 50 * times, wave, kills], 1), `wave ${wave}`).toBe(true);
    expect(possible('defense', [kills * 50, wave, kills]), 'more zombies than the first node has').toBe(false);
    expect(possible('defense', [(kills + 1) * 50 * times, wave, kills + 1], 1), 'more than there are').toBe(false);
    expect(possible('defense', [kills * 9 * times, wave, kills], 1), 'less than each zombie gives there').toBe(false);
    // With the same zombies, twice the points are as good there as the points are here.
    const same = all(wave, 0), both = [0, 1].map((node) => Array.from({ length: 400 }, (_, i) => possible('defense', [(i + 1) * same * NODES[node].score, wave, same], node)));
    expect(both[1]).toEqual(both[0]);
    expect(new Set(both[0]).size).toBe(2);
  }
  expect(doubts('defense', [31817 * 3 * times, 25, 1], 1054, 1)).toEqual(['too many points for its wave']);
  // At night one more in ten can come, and no more must have been dropped than on the first node.
  expect(possible('night', [600, 1300], 1)).toBe(true);
  const most = (node: number) => Array.from({ length: 9000 }, (_, i) => i).findLast((kills) => possible('night', [600, kills], node))!;
  expect(most(1)).toBeGreaterThan(most(0));
  expect(most(1)).toBeLessThan(most(0) * 1.11);
  for (const kills of [20, 200, 400]) expect(possible('night', [600, kills], 1)).toBe(possible('night', [600, kills]));
  expect(doubts('night', [600, 827], null, 1)).toEqual([]);
  // Olympics is the same everywhere, and a node that does not exist gives nothing.
  expect(possible('olympics', [89.3], 1)).toBe(true);
  for (const odd of [-1, 0.5, NODES.length, NaN, Infinity, '1', null, {}]) expect(possible('olympics', [30], odd), String(odd)).toBe(false);
});

test('the owner sees why a result looks forged, those players first, and nobody else does', async () => {
  const kills = bonkedBefore(25), fast = Math.ceil(quickest('defense', [1, 25, 1]) * 1000), key = (c: string) => c.repeat(22);
  const list = async () => (await (await listPlayers({ env: { DB, STATS_KEY: 'secret' }, request: new Request(`${SITE}/api/moderate`, { headers: { Authorization: 'Bearer secret' } }) })).json()).players;
  await post({ name: 'Real', mode: 'defense', entry: [kills * 45, 25, kills] });
  await post({ key: B, name: 'Fast', mode: 'defense', entry: [kills * 40, 25, kills], began: Date.now() - fast });
  await post({ key: key('c'), name: 'Rich', mode: 'defense', entry: [kills * 100, 25, kills] });
  await post({ key: key('c'), name: 'Rich', entry: [94] });
  await post({ key: key('f'), name: 'Owl', mode: 'night', entry: [1000, 2000] });
  await post({ key: key('d'), name: 'Hidden', entry: [94] });
  sqlite.exec("UPDATE board_players SET hidden = 1 WHERE name = 'Hidden'");
  expect((await list()).map((p: any) => [p.name, p.doubts])).toEqual([
    ['Rich', ['Zombie attack: too many points for its wave', 'Olympics: farther than any known throw']],
    ['Fast', ['Zombie attack: unusually fast']],
    ['Owl', ['Night Shift: longer than 15 minutes']],
    ['Hidden', ['Olympics: farther than any known throw']],
    ['Real', []],
  ]);
  expect((await list())[0]).toEqual({ id: expect.any(String), name: 'Rich', country: 'IL', hidden: 0, score: kills * 100, nights: null, metres: 94, doubts: expect.any(Array), results: expect.any(Array) });
  for (const row of (await read('all') as any).defense) expect(Object.keys(row).sort()).toEqual(['country', 'early', 'name', 'node', 'value', 'wave']);

  // The time goes along to a linked device, and with a better result it is that one's.
  await onRequestDelete({ env: { DB }, request: new Request(`${SITE}/api/board`, { method: 'DELETE', headers: { Origin: SITE }, body: JSON.stringify({ key: B, into: key('e') }) }) });
  expect((await list()).find((p: any) => p.name === 'Fast').doubts).toEqual(['Zombie attack: unusually fast']);
  await post({ key: key('e'), name: 'Fast', mode: 'defense', entry: [kills * 41, 25, kills] });
  expect((await list()).find((p: any) => p.name === 'Fast').doubts).toEqual([]);
});

test('a board from before the time was kept gets its column, and doubts nobody for it', async () => {
  const kills = bonkedBefore(25), env = { DB, STATS_KEY: 'secret' };
  await post({ mode: 'defense', entry: [kills * 45, 25, kills] });
  for (const next of [() => listPlayers({ env, request: new Request(`${SITE}/api/moderate`, { headers: { Authorization: 'Bearer secret' } }) }), () => post({ mode: 'defense', entry: [kills * 46, 25, kills] }), () => post({ key: B, name: 'Noa', entry: [30] })]) {
    sqlite.exec('ALTER TABLE board DROP COLUMN seconds');
    const answer = await next();
    expect([200, 204]).toContain(answer.status);
    if (answer.status === 200) expect((await answer.json()).players).toMatchObject([{ name: 'Dana', doubts: [] }]);
  }
  expect((await read('all') as any).defense).toMatchObject([{ value: kills * 46 }]);
});

test('flags are the ones of the list, and all have an English name', () => {
  expect(flagOf('IL')).toBe('🇮🇱');
  expect(new Set(COUNTRIES).size).toBe(COUNTRIES.length);
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  for (const code of COUNTRIES) expect(names.of(code), code).not.toBe(code);
  expect([acceptCountry('FR'), acceptCountry('fr'), acceptCountry('ZZ'), acceptCountry(null)]).toEqual(['FR', '', '', '']);
});

/* ---------- Receipts ---------- */

/** Asks for a receipt. No database: there is nothing that it could store. */
const askFor = (body: object, headers: Record<string, string> = { Origin: SITE }, env: object = { TICKET_KEY }) =>
  askReceipt({ env, request: new Request(`${SITE}/api/receipt`, { method: 'POST', headers, body: JSON.stringify(body) }) });
const receiptFor = async (body: object) => {
  const answer = await askFor(body);
  return answer.ok ? (await answer.json()).receipt as string : answer.status;
};
/** The receipt of a result that was begun an hour ago. */
const proven = async (mode: BoardMode, entry: number[], key = A, node?: unknown) => await receiptFor({ key, mode, entry, node, ticket: await makeTicket(TICKET_KEY, mode, await boardId(key), Date.now() - HOUR) }) as string;
/** The receipt of a result from before there were tickets for everyone. */
const unproven = async (mode: BoardMode, entry: number[], at = TICKETS_SINCE - HOUR, key = A) => await receiptFor({ key, mode, entry, at }) as string;
const hand = (receipt: unknown, key = A, name = 'Dana') => send({ key, name, country: 'IL', result: { receipt } });
const rows = () => sqlite.prepare('SELECT mode, week, value, seconds, node, unproven, invalid FROM board ORDER BY mode, week').all().map((r) => ({ ...r }));
/** The best of all time: metres, whether unproven, and what was struck out. */
const best = () => rows().filter((r) => r.week === 0).map((r) => [r.value, r.unproven, r.invalid]);
const metres = async (span = 'all') => (await read(span) as any).olympics.map((r: any) => r.value);
/** Runs something as if it were this time. */
async function at<T>(time: number, then: () => Promise<T>) {
  const real = Date.now;
  Date.now = () => time;
  try { return await then(); } finally { Date.now = real; }
}
/** A time at which results from before are taken. */
const THEN = TICKETS_SINCE + 1000;
const OWNER = { Authorization: 'Bearer secret', Origin: SITE };
const listed = async () => (await (await listPlayers({ env: { DB, STATS_KEY: 'secret' }, request: new Request(`${SITE}/api/moderate`, { headers: OWNER }) })).json()).players;
/** Strikes out a result of a player, or restores it. */
const strike = async (value: unknown, { invalid = true, key = A, mode = 'olympics', wave = 0, headers = OWNER }: { invalid?: unknown; key?: string; mode?: string; wave?: unknown; headers?: Record<string, string> } = {}) =>
  (await moderate({ env: { DB, STATS_KEY: 'secret' }, request: new Request(`${SITE}/api/moderate`, { method: 'POST', headers, body: JSON.stringify({ id: await boardId(key), mode, value, wave, invalid }) }) })).status;
const link = (key: string, into: string) => onRequestDelete({ env: { DB }, request: new Request(`${SITE}/api/board`, { method: 'DELETE', headers: { Origin: SITE }, body: JSON.stringify({ key, into }) }) });

test('a receipt brings a result to the board later, and nothing is stored before that', async () => {
  const receipt = await proven('olympics', [30.25]);
  expect(sqlite.prepare('SELECT name FROM sqlite_master').all()).toEqual([]);
  expect(receipt).not.toContain(A);
  expect((await hand(receipt)).status).toBe(204);
  expect(rows()).toMatchObject([{ week: 0 }, {}].map((r) => ({ mode: 'olympics', value: 30.25, seconds: 3600, node: 0, unproven: 0, invalid: 0, ...r })));
  expect((await hand(receipt)).status).toBe(204); // The answer got lost, so it is sent again.
  expect(await metres()).toEqual([30.25]);
  for (const [mode, entry] of [['defense', [60, 1, 3]], ['night', [100, 40]]] as const) expect((await hand(await proven(mode, [...entry]))).status, mode).toBe(204);
  expect(await read('all')).toMatchObject({ defense: [{ value: 60, wave: 1 }], night: [{ value: 100, wave: 40 }] });
});

test('the receipt of an earlier week counts only for all time', async () => {
  const receipt = await proven('olympics', [30]);
  await at(Date.now() + 8 * DAY, async () => {
    expect((await hand(receipt)).status).toBe(204);
    expect([await metres('week'), await metres()]).toEqual([[], [30]]);
  });
  expect(rows().map((r) => r.week)).toEqual([0]);
});

test('a receipt is good for a year, for one player, and only as it was given out', async () => {
  const receipt = await proven('olympics', [30]), payload = receipt.slice(0, -65), signature = receipt.slice(-64), old = await at(THEN, () => unproven('olympics', [30]));
  const accepted = { mode: 'olympics' as const, entry: [30], node: 0, began: Date.now() - HOUR, seconds: 60, unproven: false };
  for (const [what, odd] of Object.entries({
    none: null, number: 7, list: [receipt], empty: '', 'without signature': payload, 'another result': receipt.replace('[30]', '[80]'), 'another mode': receipt.replace('olympics', 'night'), 'another mark': old.replace('true', 'false'),
    unsigned: `${payload}.${'0'.repeat(64)}`, 'signature of a ticket': `${payload}.${(await makeTicket(TICKET_KEY, 'olympics', await boardId(A), Date.now())).slice(-64)}`, 'not JSON': `[x].${signature}`,
    'of another player': await proven('olympics', [30], B), 'of another key': await makeReceipt('other', await boardId(A), accepted), long: `[${'1'.repeat(210)}].${signature}`,
  })) expect((await hand(odd)).status, what).toBe(400);
  await at(Date.now() + 366 * DAY, async () => expect((await hand(receipt)).status).toBe(400));
  expect(sqlite.prepare('SELECT name FROM sqlite_master').all()).toEqual([]);
  await at(Date.now() + 364 * DAY, async () => expect((await hand(receipt)).status).toBe(204));
  // A ticket is no receipt, and a receipt is no ticket.
  expect((await hand(await makeTicket(TICKET_KEY, 'olympics', await boardId(A), Date.now()))).status).toBe(400);
  expect((await send({ key: A, name: 'Dana', country: 'IL', result: { mode: 'olympics', entry: [30], ticket: receipt } })).status).toBe(400);
  expect((await send({ key: A, name: 'Dana', country: 'IL', result: { receipt } }, { Origin: SITE }, { DB })).status).toBe(503);
});

test('a receipt is only given for what a ticket is good for', async () => {
  const id = await boardId(A), good = await makeTicket(TICKET_KEY, 'olympics', id, Date.now() - HOUR), body = { key: A, mode: 'olympics', entry: [30], ticket: good };
  expect(await receiptFor(body)).toEqual(expect.any(String));
  for (const part of [{ key: 'short' }, { key: 7 }, { key: B }, { mode: 'practice' }, { mode: 'night', entry: [100, 40] }, { entry: [96] }, { entry: null }, { entry: ['30'] }, { entry: [] }, { ticket: null }, { ticket: 7 }, { ticket: `${good}0` },
    { ticket: await makeTicket(TICKET_KEY, 'olympics', id, Date.now() - 3 * DAY) }, { ticket: await makeTicket('other', 'olympics', id, Date.now() - HOUR) }]) expect(await receiptFor({ ...body, ...part }), JSON.stringify(part)).toBe(400);
  const kills = bonkedBefore(20), entry = [kills * 20, 20, kills];
  expect(await receiptFor({ key: A, mode: 'defense', entry, ticket: await makeTicket(TICKET_KEY, 'defense', id, Date.now() - Math.ceil(quickest('defense', entry) * 500)) }), 'too fast').toBe(400);
  expect((await askFor({ ...body, more: 'x'.repeat(300) })).status).toBe(413);
  expect([(await askFor(body, {})).status, (await askFor(body, { Origin: 'https://evil.example' })).status, (await askFor(body, undefined, {})).status]).toEqual([403, 403, 503]);
  for (const odd of [null, 7, 'x', []]) expect((await askFor(odd as any)).status).toBe(400);
});

test('results from before the tickets are taken for 30 days, only with an earlier date, and marked', async () => {
  await at(THEN, async () => {
    for (const time of [TICKETS_SINCE, TICKETS_SINCE + 1, Date.now(), -1, 1.5, null, 'x', undefined, 1e300]) expect(await receiptFor({ key: A, mode: 'olympics', entry: [30], at: time }), String(time)).toBe(400);
    expect(await receiptFor({ key: A, mode: 'olympics', entry: [96], at: 5 })).toBe(400);
    expect((await hand(await unproven('olympics', [30], TICKETS_SINCE - 1))).status).toBe(204);
    expect(rows()).toMatchObject([0, weekOf(TICKETS_SINCE - 1)].map((week) => ({ week, value: 30, seconds: null, unproven: 1 })));
    expect((await hand(await unproven('night', [100, 40], 0))).status).toBe(204); // From before the date was kept.
    expect([(await read() as any).night, (await read('all') as any).night]).toMatchObject([[], [{ value: 100 }]]);
    // Players do not see the mark.
    expect(Object.keys((await read('all') as any).olympics[0]).sort()).toEqual(['country', 'early', 'name', 'node', 'value', 'wave']);
  });
  const late = await at(OLD_UNTIL - 1, () => unproven('olympics', [40]));
  expect(late).toEqual(expect.any(String));
  await at(OLD_UNTIL, async () => {
    expect(await receiptFor({ key: A, mode: 'olympics', entry: [30], at: 5 })).toBe(400);
    expect((await hand(late)).status).toBe(204); // Handed in in time, so the player can still join with it.
  });
});

test('the better result stays, with or without a ticket, and of the same one that with a ticket', () => at(THEN, async () => {
  for (const [receipt, then] of [
    [await proven('olympics', [30]), [30, 0, 0]], [await unproven('olympics', [20]), [30, 0, 0]], [await unproven('olympics', [30]), [30, 0, 0]],
    [await unproven('olympics', [40]), [40, 1, 0]], [await proven('olympics', [35]), [40, 1, 0]], [await proven('olympics', [40]), [40, 0, 0]],
  ] as const) {
    await hand(receipt);
    expect(best()).toEqual([then]);
  }
}));

test('a result that the owner strikes out stays out, until any other one with a ticket takes its place', () => at(THEN, async () => {
  const old = await unproven('olympics', [60]);
  await hand(old);
  await hand(await proven('defense', [60, 1, 3]));
  expect(await strike(60)).toBe(204);
  expect([await metres(), await metres('week')]).toEqual([[], []]);
  expect((await read('all') as any).defense).toHaveLength(1); // Only the one result.
  expect((await listed())[0].results).toContainEqual({ mode: 'olympics', value: 60, wave: 0, node: 0, ever: 1, week: 1, unproven: 1, invalid: 1 });
  await hand(old);
  await hand(await unproven('olympics', [70])); // Nor anything else without a ticket.
  expect(await metres()).toEqual([]);
  expect(await strike(60, { invalid: false })).toBe(204);
  expect([await metres(), await metres('week')]).toEqual([[60], [60]]);

  await strike(60);
  await hand(await proven('olympics', [12]));
  expect([await metres(), await metres('week')]).toEqual([[12], [12]]);
  await hand(old); // Still out, also now that a lower one is there.
  expect(await metres()).toEqual([12]);
  expect(await strike(60, { invalid: false })).toBe(404); // It is gone.
  await hand(await proven('olympics', [11]));
  await hand(await proven('olympics', [13]));
  expect(await metres()).toEqual([13]);
}));

test('a struck out result with a ticket does not come back with the same ticket or receipt', async () => {
  const receipt = await proven('olympics', [50]);
  await hand(receipt);
  await strike(50);
  await hand(receipt);
  await post({ entry: [50] });
  expect(await metres()).toEqual([]);
  await post({ entry: [20] });
  await hand(receipt);
  expect(await metres()).toEqual([20]);
});

test('only the owner strikes out results, one at a time', async () => {
  await post({ entry: [30] });
  await post({ key: B, name: 'Noa', entry: [30] });
  expect(await strike(30, { headers: { Origin: SITE } })).toBe(401);
  expect(await strike(30, { headers: { Authorization: 'Bearer secret' } })).toBe(403);
  for (const odd of [{ mode: 'practice' }, { mode: "olympics' OR 1=1" }, { wave: null }, { wave: '0' }, { invalid: 1 }, { invalid: null }]) expect(await strike(30, odd), JSON.stringify(odd)).toBe(400);
  for (const odd of [null, '30', [30]]) expect(await strike(odd), String(odd)).toBe(400);
  expect(await strike(31)).toBe(404);
  expect(await metres()).toEqual([30, 30]);
  await strike(30, { key: B });
  expect((await read('all') as any).olympics.map((r: any) => r.name)).toEqual(['Dana']);
  // A result of this week that is not the best of all time is on the list as well.
  sqlite.exec('UPDATE board SET value = 80 WHERE week = 0 AND invalid = 0');
  expect((await listed()).find((p: any) => p.name === 'Dana').results).toEqual([expect.objectContaining({ value: 80, ever: 1, week: 0 }), expect.objectContaining({ value: 30, ever: 0, week: 1 })]);
});

test('marks and struck out results go along to a linked device', () => at(THEN, async () => {
  // To a key with nothing there.
  await hand(await unproven('olympics', [60]));
  await strike(60);
  await link(A, B);
  expect(best()).toEqual([[60, 1, 60]]);
  expect(await metres()).toEqual([]);
  // What is valid takes the place of what was struck out, but not the other way round.
  await hand(await proven('olympics', [20]));
  await link(A, B);
  expect(best()).toEqual([[20, 0, 60]]);
  await link(B, A);
  await hand(await unproven('olympics', [60], undefined, B), B);
  await strike(60, { key: B });
  await link(B, A);
  expect(best()).toEqual([[20, 0, 60]]);
  // Struck out on one device only: then the same one is out on the other too.
  sqlite.exec('DELETE FROM board');
  await hand(await unproven('olympics', [60]));
  await hand(await unproven('olympics', [60], undefined, B), B);
  await strike(60);
  await link(A, B);
  expect(await metres()).toEqual([]);
  sqlite.exec('DELETE FROM board');
  await hand(await unproven('olympics', [50]));
  await link(A, B);
  expect(best()).toEqual([[50, 1, 0]]);
}));

test('a board from before the marks gets their columns, and keeps its results', async () => {
  await post({ entry: [30] });
  const older = () => { for (const column of ['node', 'unproven', 'invalid']) sqlite.exec(`ALTER TABLE board DROP COLUMN ${column}`); };
  older();
  expect(await metres()).toEqual([30]);
  older();
  expect((await post({ entry: [31] })).status).toBe(204);
  older();
  expect((await listed())[0].results).toMatchObject([{ value: 31, unproven: 0, invalid: 0 }]);
  older();
  expect(await strike(31)).toBe(204);
  expect(await metres()).toEqual([]);
});

/* ---------- Technology nodes ---------- */

/** A score just beyond what the first node can give, but not the next one, where every zombie counts twice. */
const KILLS = bonkedBefore(12), LATER = [1 + KILLS * Array.from({ length: 9999 }, (_, i) => i).findLastIndex((points) => possible('defense', [KILLS * points, 12, KILLS])) + KILLS, 12, KILLS];
/** What the board holds of all time: value and node. */
const nodesOf = () => rows().filter((r) => r.week === 0).map((r) => [r.mode, r.value, r.node]);

test('a result is stored and shown with its node, by ticket and by receipt', async () => {
  expect([possible('defense', LATER, 1), possible('defense', LATER)]).toEqual([true, false]);
  expect((await post({ mode: 'defense', entry: LATER, node: 1 })).status).toBe(204);
  expect((await hand(await proven('night', [100, 40], A, 1))).status).toBe(204);
  expect((await post({ key: B, name: 'Noa', mode: 'defense', entry: [60, 1, 3] })).status).toBe(204); // As the version before the nodes sends it.
  for (const span of ['week', 'all']) expect(await read(span)).toMatchObject({ defense: [{ value: LATER[0], node: 1 }, { value: 60, node: 0 }], night: [{ value: 100, node: 1 }] });
  // Olympics is the same on every node.
  await post({ entry: [30], node: 1 });
  await hand(await proven('olympics', [31], A, 1));
  expect((await read('all') as any).olympics).toMatchObject([{ value: 31, node: 0 }]);
});

test('a node that does not exist, or on which the result is not possible, is refused', async () => {
  const before = { DB: { batch: () => { throw new Error('asked the database'); } }, TICKET_KEY };
  for (const node of ['1', 'x', '', 2, NODES.length, -1, 0.5, 1e300, true, null, [1], {}]) for (const [mode, entry] of [['defense', [60, 1, 3]], ['night', [100, 40]], ['olympics', [30]]] as const) {
    expect((await post({ mode, entry: [...entry], node }, undefined, before)).status, `${mode} ${JSON.stringify(node)}`).toBe(400);
    expect(await proven(mode, [...entry], A, node), `${mode} ${JSON.stringify(node)}`).toBe(400);
  }
  for (const node of [0, undefined]) {
    expect((await post({ mode: 'defense', entry: LATER, node }, undefined, before)).status).toBe(400);
    expect(await proven('defense', LATER, A, node)).toBe(400);
  }
  // Too few points for what each zombie gives there.
  expect((await post({ mode: 'defense', entry: [30, 1, 3], node: 1 })).status).toBe(400);
  // The node in a receipt is signed too.
  const receipt = await proven('defense', LATER, A, 1);
  expect((await hand(receipt.replace('],1,', '],0,'))).status).toBe(400);
  expect((await hand(receipt)).status).toBe(204);
  expect(await at(THEN, () => receiptFor({ key: A, mode: 'defense', entry: LATER, node: 1, at: 0 })), 'from before the tickets').toBe(400);
  await at(THEN, async () => { await hand(await receiptFor({ key: B, mode: 'defense', entry: [60, 1, 3], node: 1, at: 0 }) as string, B); });
  expect(rows().filter((r) => r.unproven).map((r) => r.node)).toEqual([0]);
});

test('the node goes along with the better result, and does not count in the ranking', async () => {
  const entry = [KILLS * 60, 12, KILLS];
  await post({ mode: 'defense', entry });
  await post({ mode: 'defense', entry, node: 1 });
  expect(nodesOf()).toEqual([['defense-2', entry[0], 0]]); // The same, so the first one stays, as `beats` says.
  expect(beats('defense', entry, entry)).toBe(false);
  await post({ mode: 'defense', entry: LATER, node: 1 });
  await post({ mode: 'defense', entry: [entry[0] + 1, 12, KILLS] });
  expect(nodesOf()).toEqual([['defense-2', LATER[0], 1]]);
  await post({ mode: 'defense', entry: [LATER[0] + 1, 13, bonkedBefore(13)], node: 1 });
  await post({ mode: 'defense', key: B, name: 'Noa', entry: [LATER[0] + 1, 26, bonkedBefore(26)] });
  expect((await read('all') as any).defense.map((r: any) => [r.name, r.node])).toEqual([['Dana', 1], ['Noa', 0]]); // By time, not by node.
});

test('the node moves with the result between two linked keys', async () => {
  await post({ mode: 'defense', entry: LATER, node: 1 });
  await post({ mode: 'night', entry: [100, 40] });
  await post({ mode: 'defense', key: B, name: 'Noa', entry: [60, 1, 3] });
  await post({ mode: 'night', key: B, name: 'Noa', entry: [120, 40], node: 1 });
  const best = [['defense-2', LATER[0], 1], ['night', 120, 1]];
  await link(A, B);
  expect(nodesOf()).toEqual(best);
  await link(B, A);
  expect(nodesOf()).toEqual(best);
});

test('the owner sees the node of each result, and the doubts go by it', async () => {
  const kills = bonkedBefore(25), entry = [kills * 100, 25, kills];
  await post({ mode: 'defense', entry, node: 1 });
  await post({ key: B, name: 'Noa', mode: 'defense', entry });
  const all = await listed();
  expect(all.map((p: any) => [p.name, p.doubts, p.results.map((r: any) => r.node)])).toEqual([['Noa', ['Zombie attack: too many points for its wave'], [0]], ['Dana', [], [1]]]);
  expect(await strike(entry[0], { mode: 'defense', wave: 25 })).toBe(204);
  expect((await read('all') as any).defense.map((r: any) => r.name)).toEqual(['Noa']);
});

test('of the results of a player the best of all time and of this week are kept', () => {
  const now = Date.parse('2027-01-06T12:00Z'), r = (metres: number, days: number) => ({ entry: [metres], at: now - days * DAY });
  const old = r(50, 20), week = r(30, 1), low = r(10, 0), top = r(60, 0);
  expect(keepers('olympics', [], now)).toEqual([]);
  expect(keepers('olympics', [old, week, low], now)).toEqual([old, week]);
  expect(keepers('olympics', [old, week, low, top], now)).toEqual([top]);
  expect(keepers('olympics', [old, r(50, 19)], now)).toEqual([old]);
  expect(keepers('night', [{ entry: [100, 5], at: now }, { entry: [100, 9], at: now }], now)).toEqual([{ entry: [100, 9], at: now }]);
});
