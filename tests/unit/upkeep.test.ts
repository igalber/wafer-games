import { expect, test } from '@playwright/test';
import type { DatabaseSync } from 'node:sqlite';
import { onRequestDelete, onRequestGet, onRequestPost } from '../../functions/api/diagnostics';
import { onRequestGet as readTotals } from '../../functions/api/totals';
import { DAY, SITE } from '../../functions/shared';
import { DAILY, FULL, KEPT, NEW, stored } from '../../functions/upkeep';
import { BADGES } from '../../src/badges';
import { WEB, type WebNode } from '../../src/balance';
import { RELEASE } from '../../src/world';
import { crowd, settle } from './crowd';
import { database } from './d1';

/* How much of the play statistics is kept, for how long, and how players are erased from them. */

let sqlite: DatabaseSync, DB: any;
test.beforeEach(() => { ({ sqlite, DB } = database()); });
test.afterEach(() => sqlite.close());

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ANN = id(1), BOB = id(2), CAT = id(3);
const ask = (method: string, body: unknown) => new Request(`${SITE}/api/diagnostics`, { method, headers: { Origin: SITE }, body: JSON.stringify(body) });
const send = async (player: string, name = 'time', data: object = { silicon: 1 }, state: object = { release: RELEASE }) => (await onRequestPost({ env: { DB }, request: ask('POST', { player, name, mode: 'defense', data, state }) })).status;
const erase = async (player: string) => (await onRequestDelete({ env: { DB }, request: ask('DELETE', { player }) })).status;
const look = (days = 0) => onRequestGet({ env: { DB, STATS_KEY: 'secret' }, request: new Request(`${SITE}/api/diagnostics?days=${days}`, { headers: { Authorization: 'Bearer secret' } }) });
const read = async (days = 0) => await (await look(days)).json() as Record<string, Record<string, any>[]>;
const shattered = async () => {
  sqlite.exec('UPDATE totals SET at = 0');
  return (await (await readTotals({ env: { DB }, request: new Request(`${SITE}/api/totals`) })).json()).shattered;
};
const one = (sql: string) => Object.values(sqlite.prepare(sql).get() ?? { none: null })[0] as any;
const count = (table: string, where = 'true') => one(`SELECT COUNT(*) FROM ${table} WHERE ${where}`) as number;
const nextDay = () => sqlite.exec('UPDATE limits SET day = day - 1');
const indexed = () => count('sqlite_master', "name = 'events_player'") === 1;
/** Events of a player as if they had been sent, one after another. */
const add = (player: string, n: number, at = Date.now()) => {
  sqlite.exec(`INSERT OR IGNORE INTO players (id, first, last, touch, badges, upgrades) VALUES ('${player}', ${at}, ${at}, 0, '[]', '[]')`);
  sqlite.exec(`INSERT INTO events (at, player, name, mode, data) SELECT ${at}, '${player}', 'time', 'defense', '{"silicon":1}' FROM json_each('[${Array(n).fill(0)}]')`);
};
/** How many rows are gone after it. */
const deletedBy = async (work: () => Promise<unknown>) => {
  const was = count('events') + count('players');
  await work();
  return was - count('events') - count('players');
};

test.describe('the database as it was before', () => {
  const now = Date.now(), made = crowd(300, 3, now);
  test.beforeEach(() => {
    sqlite.exec(`CREATE TABLE players (id TEXT PRIMARY KEY, first INTEGER, last INTEGER, country TEXT, touch INTEGER, badges TEXT, upgrades TEXT, score REAL, metres REAL, streak REAL, release INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE events (at INTEGER, player TEXT, name TEXT, mode TEXT, data TEXT);
      CREATE TABLE totals (id INTEGER PRIMARY KEY, at INTEGER, upto INTEGER, shattered INTEGER, bonked INTEGER);
      CREATE TABLE limits (name TEXT, day INTEGER, n INTEGER, PRIMARY KEY (name, day)) WITHOUT ROWID;
      INSERT INTO limits VALUES ('events', ${Math.floor(now / DAY)}, 900)`);
    settle(sqlite, made);
  });

  test('goes on with all that is in it, and gets its index', async () => {
    // The menu, the statistics and an erasure, before anything has made the index.
    const sum = await shattered(), old = await read();
    expect(sum).toBeGreaterThan(1000);
    expect(indexed()).toBe(false);
    expect(await Promise.all([send(ANN), send(BOB)])).toEqual([204, 204]);
    expect(indexed()).toBe(true);
    expect(count('events')).toBe(made.events.length + 2);
    expect(await shattered()).toBe(sum + 2);
    const s = await read();
    expect(s.runs).toEqual(old.runs);
    expect(s.totals[0].players).toBe(old.totals[0].players + 2);
    // The written rows of the index are taken from the places of the day.
    expect(one("SELECT n FROM limits WHERE name = 'events'")).toBeGreaterThanOrEqual(900 + made.events.length / 4);
    expect(s.storage[0].stored).toBeLessThan(FULL);
    // Neither those places nor the 900 from earlier in the day are taken off what was found.
    expect(one("SELECT n FROM limits WHERE name = 'stored'")).toBeGreaterThanOrEqual(made.events.length);
  });

  test('erases a player with the first request of all', async () => {
    const [{ 0: player }] = made.players as [string][], sum = await shattered();
    expect(await erase(player)).toBe(204);
    expect([count('events', `player = '${player}'`), count('players', `id = '${player}'`)]).toEqual([0, 0]);
    expect(await shattered()).toBe(sum);
  });

  test('works without the index while there are too many events for it', async () => {
    sqlite.exec(`UPDATE limits SET n = ${DAILY - 10} WHERE name = 'events'`);
    const [{ 0: player }] = made.players as [string][];
    expect(await send(ANN)).toBe(204);
    expect(await erase(player)).toBe(204);
    expect(indexed()).toBe(false);
    expect(count('players', `id = '${player}' AND erased`)).toBe(1);
    nextDay();
    expect(await send(ANN)).toBe(204);
    expect(indexed()).toBe(true);
    expect([count('events', `player = '${player}'`), count('players', `id = '${player}'`)]).toEqual([0, 0]);
  });
});

test('what the game sends is stored unchanged', async () => {
  const all = (n: WebNode): string[] => [n.id, ...n.next.flatMap(all)];
  const state = { release: RELEASE, badges: BADGES.map((b) => b.id), upgrades: all(WEB), score: 1234567, metres: 123.45678901234567, streak: 1234 };
  const events: [string, object][] = [
    ['visit', { load: 12.3 }], ['play', {}], ['run', { wave: 200, score: 12345678, kills: 12345, seconds: 12345, upgrades: 90 }], ['lot', { best: 123.45678901234567, total: 1234.5678901234567, injured: 8 }], ['share', { way: 'whatsapp' }],
    ['time', { seconds: 36000, fps: 60, silicon: 99999, explosive: 9999, ricochet: 9999, sic: 9999, taiko: 9999, bonked: 99999, laser: 9999, xray: 9999, litho: 9999, cryo: 9999, killall: 9999, emo: 9999, lock: 9999, injured: 9999, thrown: 9999, closed: 9999 }],
    ['error', { message: '—'.repeat(200), stack: '—'.repeat(300) }],
  ];
  for (const [name, data] of events) {
    expect(await send(ANN, name, data, state)).toBe(204);
    expect(JSON.parse(one('SELECT data FROM events ORDER BY rowid DESC LIMIT 1'))).toEqual({ release: RELEASE, ...data });
  }
  expect([one('SELECT badges FROM players'), one('SELECT upgrades FROM players')].map((l) => JSON.parse(l))).toEqual([state.badges, state.upgrades]);
});

test('an event takes only so much room', async () => {
  const long = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`${i}${'k'.repeat(40)}`, 0.12345678901234567]));
  const ids = Array.from({ length: 80 }, (_, i) => `x${i}`.padEnd(24, 'y'));
  expect(await send(ANN, 'time', long, { release: RELEASE, badges: ids })).toBe(204);
  expect(one('SELECT MAX(octet_length(badges), octet_length(upgrades)) FROM players')).toBeLessThanOrEqual(1500);
  expect(JSON.parse(one('SELECT badges FROM players')).length).toBeGreaterThan(40);
  await send(ANN, 'visit', { message: '—'.repeat(300), way: '—'.repeat(300), load: 1 });
  await send(ANN, 'error', { message: '\u0001'.repeat(300), stack: '\u0001'.repeat(300) });
  expect(sqlite.prepare('SELECT name, octet_length(data) AS size FROM events').all().filter((e) => Number(e.size) > (e.name === 'error' ? 1600 : 400))).toEqual([]);
  // What still fits is kept.
  expect(JSON.parse(one("SELECT data FROM events WHERE name = 'visit'"))).toEqual({ release: RELEASE, load: 1 });
  for (const wave of [2.5, -1, 201, 1e9]) await send(ANN, 'run', { wave, seconds: 5 });
  expect(new Set(sqlite.prepare("SELECT data FROM events WHERE name = 'run'").all().map((e) => e.data))).toEqual(new Set([JSON.stringify({ release: RELEASE, seconds: 5 })]));
});

test('events and players are kept for 13 months, and the totals on the menu for good', async () => {
  const today = Math.floor(Date.now() / DAY), long = (today - KEPT) * DAY;
  await send(CAT);
  add(ANN, 5, long - 1);
  add(BOB, 4, long);
  add(CAT, 3);
  // In the order they came in.
  sqlite.exec(`UPDATE events SET rowid = 100 WHERE rowid = 1; UPDATE totals SET upto = 0, shattered = 0`);
  nextDay();
  expect(await send(CAT)).toBe(204);
  expect([count('events', `player = '${ANN}'`), count('events', `player = '${BOB}'`), count('events', `player = '${CAT}'`)]).toEqual([0, 4, 5]);
  expect(sqlite.prepare('SELECT id FROM players ORDER BY id').all().map((p) => p.id)).toEqual([BOB, CAT]);
  expect(await shattered()).toBe(14);
  expect((await read()).counts[0].silicon).toBe(9);
});

test('a long time after the last event there is nothing left but the totals', async () => {
  await send(ANN);
  await send(BOB);
  expect(await shattered()).toBe(2);
  const months = KEPT + 1;
  sqlite.exec(`UPDATE events SET at = at - ${months * DAY}; UPDATE players SET first = first - ${months * DAY}, last = last - ${months * DAY}; UPDATE limits SET day = day - ${months}`);
  expect(await send(CAT)).toBe(204);
  expect([count('events'), count('players')]).toEqual([1, 1]);
  expect(await shattered()).toBe(3); // The new event has a number of its own, not that of one that was counted.
});

test('a day deletes only so much, and the next ones go on', async () => {
  await send(CAT);
  const old = Date.now() - (KEPT + 9) * DAY;
  for (let i = 0; i < 4; i++) add(id(100 + i), 2000, old + i);
  add(BOB, 9000);
  sqlite.exec(`UPDATE events SET rowid = 100000 WHERE player = '${CAT}'; UPDATE totals SET upto = 0, shattered = 0; UPDATE players SET erased = 5 WHERE id = '${BOB}'`);
  const left = [];
  for (let day = 0; day < 5; day++) {
    nextDay();
    expect(await deletedBy(() => Promise.all([send(CAT), send(CAT)]))).toBeLessThanOrEqual(9_010);
    expect((await read()).storage[0].stored).toBeLessThan(count('events') + 150);
    left.push([count('events', `player = '${BOB}'`), count('events', `at < ${old + 9}`), count('players')]);
    // The places of the day pay for them too.
    expect(one("SELECT n FROM limits WHERE name = 'events' ORDER BY day DESC LIMIT 1")).toBeLessThanOrEqual(DAILY);
  }
  expect(left).toEqual([[3000, 5000, 6], [0, 2000, 5], [0, 0, 1], [0, 0, 1], [0, 0, 1]]);
  expect(await shattered()).toBe(17_011);
});

test('once it is full nothing new is taken, until there is room again', async () => {
  expect(await send(ANN)).toBe(204);
  expect((await read()).storage).toEqual([{ stored: expect.any(Number), most: FULL }]);
  sqlite.exec(`UPDATE limits SET n = ${FULL} WHERE name = 'stored'`);
  expect(await send(ANN)).toBe(429);
  expect(await send(BOB)).toBe(429);
  expect([count('events'), count('players')]).toEqual([1, 1]);
  expect((await read()).storage[0].stored).toBeGreaterThanOrEqual(FULL);
  expect(await erase(ANN)).toBe(204);
  expect(count('players')).toBe(0);
  nextDay();
  expect(await send(BOB)).toBe(204);
  expect((await read()).storage[0].stored).toBeLessThan(100);
});

test('what is stored is measured by the number of events, of players, and by their size', async () => {
  await send(ANN);
  const measured = async (fill: () => void) => {
    sqlite.exec('DELETE FROM events; DELETE FROM players; DELETE FROM limits');
    await send(ANN);
    fill();
    nextDay();
    await send(ANN);
    // Less what came in since.
    return (await read()).storage[0].stored - 12;
  };
  expect(await measured(() => add(BOB, 1000))).toBe(1001);
  expect(await measured(() => { add(BOB, 1000); sqlite.exec("UPDATE events SET name = 'run'"); })).toBe(2002);
  expect(await measured(() => { for (let i = 10; i < 109; i++) add(id(i), 1); })).toBe(1200);
  expect(await measured(() => { add(BOB, 1000); sqlite.exec(`UPDATE events SET data = '"${'—'.repeat(500)}"'`); })).toBeGreaterThan(4000);
});

/** What there really is, in units, worked out here and not by the database. */
const truth = () => {
  const events = sqlite.prepare('SELECT name, octet_length(data) AS size FROM events').all() as { name: string; size: number }[];
  const players = sqlite.prepare('SELECT octet_length(badges) + octet_length(upgrades) AS size FROM players').all() as { size: number }[];
  const units = events.reduce((n, e) => n + (['run', 'lot', 'share', 'error'].includes(e.name) ? 2 : 1), 0);
  const bytes = events.reduce((n, e) => n + e.size + 190, 0) + players.reduce((n, p) => n + p.size + 200, 0);
  return Math.max(units, players.length * 12, Math.floor(bytes / 400));
};

test('the count of what is stored is right on every day, and never below what there is', async () => {
  const wrong: string[] = [], batch = DB.batch;
  let measured = 0, checking = false;
  const kept = () => one("SELECT n FROM limits WHERE name = 'stored' ORDER BY day DESC LIMIT 1") as number;
  const check = async (when: string) => {
    if (checking) return;
    checking = true;
    const real = truth(), rows = count('limits', "name = 'stored'"), total = Number((await stored(DB)).stored);
    if (rows && kept() < 0) wrong.push(`${when}: ${kept()} is negative`);
    if (rows && total < real) wrong.push(`${when}: ${total} for ${real}`);
    if (rows > measured) {
      measured = rows;
      // Just found, by the first request of the day, which has not stored its own event yet.
      if (kept() !== real || total !== real) wrong.push(`${when}: found ${kept()}, which counts as ${total}, for ${real}`);
    }
    checking = false;
  };
  let day = 0;
  DB.batch = async (all: any[]) => {
    const results = await batch(all);
    await check(`day ${day}`);
    return results;
  };
  /** Many events that were accepted today. */
  const accept = (player: string, n: number, at?: number) => {
    const fresh = 1 - count('players', `id = '${player}'`);
    add(player, n, at);
    for (const [name, places] of [['events', n], ['players', fresh]]) sqlite.exec(`INSERT INTO limits VALUES ('${name}', ${Math.floor(Date.now() / DAY)}, ${places}) ON CONFLICT DO UPDATE SET n = n + excluded.n`);
  };
  const midnight = () => {
    day++;
    nextDay();
    sqlite.exec(`UPDATE events SET at = at - ${DAY}; UPDATE players SET first = first - ${DAY}, last = last - ${DAY}`);
  };

  await send(ANN);
  accept(BOB, 5000);
  await send(CAT, 'run', { wave: 3 });
  midnight();
  await send(ANN);
  accept(CAT, 300);
  await erase(BOB); // More than a day may delete at once: the next upkeep has the rest, and pays with places of its day.
  expect(count('events', `player = '${BOB}'`)).toBeGreaterThan(1000);
  midnight();
  await send(ANN);
  expect(count('events', `player = '${BOB}'`)).toBe(0);
  for (let i = 10; i < 40; i++) await send(id(i), 'error', { message: '—'.repeat(200), stack: '—'.repeat(300) });
  midnight();
  await erase(id(10)); // The first request of a day may be one of these too.
  await send(id(11), 'lot');
  midnight();
  midnight(); // A day without anyone.
  await send(ANN);
  sqlite.exec(`UPDATE events SET at = at - ${KEPT * DAY} WHERE rowid IN (SELECT rowid FROM events ORDER BY rowid LIMIT 200)`);
  midnight();
  const before = count('events');
  await send(ANN);
  expect(count('events')).toBeLessThan(before - 100);
  midnight();
  await send(ANN);
  await check('the end');
  expect(wrong).toEqual([]);
  expect(measured).toBe(7);
});

test('an event that was accepted but is not stored yet is not forgotten by the upkeep', async () => {
  await send(ANN);
  nextDay();
  sqlite.exec(`UPDATE events SET at = at - ${DAY}; UPDATE players SET first = first - ${DAY}, last = last - ${DAY}`);
  const batch = DB.batch, holds: { sql: string; reached: () => void; go: Promise<void> }[] = [];
  /** Stops whoever comes to this statement first, until it is let go. */
  const hold = (sql: string) => {
    let reached!: () => void, release!: () => void;
    const there = new Promise<void>((done) => { reached = done; }), go = new Promise<void>((done) => { release = done; });
    holds.push({ sql, reached, go });
    return { there, release };
  };
  DB.batch = async (all: { sql: string }[]) => {
    const at = holds.findIndex((h) => all.some((s) => s.sql.includes(h.sql)));
    if (at >= 0) {
      const [held] = holds.splice(at, 1);
      held.reached();
      await held.go;
    }
    return batch(all);
  };
  const upkeep = hold("SELECT 'stored'"), first = send(ANN);
  await upkeep.there;
  const storing = hold('INSERT INTO events'), other = send(BOB);
  await storing.there; // Its places are taken.
  upkeep.release();
  expect(await first).toBe(204);
  storing.release();
  expect(await other).toBe(204);
  expect(truth()).toBe(24);
  // What was there, and 12 each for the event of the one, and the player and the event of the other.
  expect((await stored(DB)).stored).toBe(12 + 3 * 12);
});

test('it cannot grow beyond its room within a day, or when the upkeep fails', async () => {
  await send(ANN);
  sqlite.exec(`UPDATE limits SET n = ${FULL} - 12 * 5 WHERE name = 'stored'; CREATE TRIGGER broken BEFORE INSERT ON limits WHEN NEW.name = 'stored' BEGIN SELECT RAISE(ABORT, 'broken'); END`);
  sqlite.exec("UPDATE limits SET n = 0 WHERE name IN ('events', 'players')");
  const log = console.error;
  let failed = 0;
  console.error = () => { failed++; };
  try {
    for (let day = 0; day < 3; day++) {
      nextDay();
      for (let i = 0; i < 4; i++) await send(ANN);
    }
  } finally {
    console.error = log;
  }
  expect(failed).toBe(3); // A try a day.
  expect(count('events')).toBe(1 + 5);
});

test('a day takes only so many new players, but goes on with those who are known', async () => {
  await send(ANN);
  sqlite.exec(`UPDATE limits SET n = ${NEW} WHERE name = 'players'`);
  expect(await send(BOB)).toBe(429);
  expect(await send(ANN)).toBe(204);
  nextDay();
  expect(await send(BOB)).toBe(204);
});

test('erasing a player who is not known writes nothing', async () => {
  await send(ANN);
  const written = one('SELECT total_changes()');
  for (let i = 0; i < 5; i++) expect(await erase(id(50 + i))).toBe(204);
  expect(one('SELECT total_changes()')).toBe(written);
});

test('erasing is never refused: beyond what a day can delete, the player is hidden at once and deleted later', async () => {
  await send(CAT);
  add(ANN, 2000);
  add(BOB, 2000);
  expect(await erase(ANN)).toBe(204);
  expect([count('events', `player = '${ANN}'`), count('players', `id = '${ANN}'`)]).toEqual([0, 0]);
  expect(await erase(BOB)).toBe(204);
  const rest = count('events', `player = '${BOB}'`);
  expect(rest).toBeGreaterThan(0);
  expect(rest).toBeLessThan(1000);
  // The next one, on a day that has nothing left.
  await send(id(4));
  expect(await erase(id(4))).toBe(204);
  const s = await read();
  expect(s.totals[0].players).toBe(1);
  expect(s.counts[0].silicon).toBe(1);
  // Asking again costs nothing, and neither changes the turn.
  const waiting = sqlite.prepare('SELECT id, erased FROM players ORDER BY id').all(), written = one('SELECT total_changes()');
  expect(await Promise.all([erase(BOB), erase(BOB), erase(id(4))])).toEqual([204, 204, 204]);
  expect(one('SELECT total_changes()')).toBe(written);
  expect(sqlite.prepare('SELECT id, erased FROM players ORDER BY id').all()).toEqual(waiting);
  // A game that is still open somewhere does not bring the player back.
  expect(await send(BOB)).toBe(204);
  expect((await read()).totals[0].players).toBe(1);
  nextDay();
  expect(await send(CAT)).toBe(204);
  expect([count('events'), count('players')]).toEqual([2, 1]);
  expect(await shattered()).toBe(4004);
});

test('those who have waited longest are deleted first', async () => {
  await send(CAT);
  sqlite.exec("INSERT INTO limits VALUES ('erase', (SELECT day FROM limits WHERE name = 'stored'), 3500)");
  for (let i = 0; i < 2100; i++) add(id(2901 + i), 1);
  sqlite.exec('UPDATE players SET erased = 9999999 - CAST(substr(id, -5) AS INTEGER) WHERE id LIKE \'%-00000000____\' AND id > \'00000000-0000-4000-8000-000000001000\'');
  nextDay();
  await send(CAT);
  expect(count('players', 'erased IS NOT NULL')).toBe(100);
  expect(one('SELECT MAX(id) FROM players')).toBe(id(3000));
  nextDay();
  await send(CAT);
  expect(count('players')).toBe(1);
});

test('erasing at the same moment as others, or as an event comes in, loses nothing', async () => {
  for (const player of [ANN, BOB, CAT]) for (let i = 0; i < 3; i++) await send(player);
  expect(await Promise.all([erase(ANN), send(CAT), erase(ANN), erase(BOB), send(CAT)])).toEqual([204, 204, 204, 204, 204]);
  expect([count('events'), count('players')]).toEqual([5, 1]);
  expect(await shattered()).toBe(11);
});

test('the totals neither miss nor repeat an event, whatever is deleted in between', async () => {
  let sum = 0;
  for (let round = 0; round < 12; round++) {
    const player = id(10 + round % 3);
    for (let i = 0; i <= round % 4; i++, sum++) await send(player);
    if (round % 2) await erase(player);
    if (round % 3 === 0) expect(await shattered()).toBe(sum);
    if (round % 5 === 0) nextDay();
  }
  for (let i = 0; i < 3; i++) await erase(id(10 + i));
  expect(count('events')).toBe(0);
  expect(await shattered()).toBe(sum);
  await send(ANN);
  expect(await shattered()).toBe(sum + 1);
  // The menu goes on asking for them once a minute only.
  const { at } = sqlite.prepare('SELECT at FROM totals').get()!;
  await send(ANN);
  await erase(ANN);
  expect(sqlite.prepare('SELECT at, shattered FROM totals').get()).toEqual({ at, shattered: sum + 2 });
});

test('after many looks in a day the page gets the last answer again', async () => {
  await send(ANN, 'visit');
  const first = await read();
  expect(first.storage[0].kept).toBeUndefined();
  sqlite.exec("INSERT INTO limits VALUES ('read', (SELECT day FROM limits WHERE name = 'stored'), 1200000)");
  await send(BOB, 'visit');
  const again = await read();
  expect(again).toEqual({ ...first, storage: [{ ...first.storage[0], stored: expect.any(Number), kept: 1 }] });
  expect(again.storage[0].stored).toBeGreaterThan(first.storage[0].stored);
  expect((await look(7)).status).toBe(429);
  nextDay();
  expect((await read()).totals[0].visits).toBe(2);
});

test('the rows that D1 charges for a look are counted', async () => {
  await send(ANN);
  const counting = { ...DB, batch: async (all: unknown[]) => (await DB.batch(all)).map((r: object) => ({ ...r, meta: { rows_read: 100 } })) };
  await onRequestGet({ env: { DB: counting, STATS_KEY: 'secret' }, request: new Request(`${SITE}/api/diagnostics`, { headers: { Authorization: 'Bearer secret' } }) });
  expect(one("SELECT n FROM limits WHERE name = 'read'")).toBe(600);
});

test('the upkeep goes on when the page is closed', async () => {
  const kept: Promise<unknown>[] = [];
  // Like that of Cloudflare, it only works when it is called on its context.
  const context = {
    env: { DB }, request: ask('POST', { player: ANN, name: 'visit' }),
    waitUntil(this: unknown, work: Promise<unknown>) {
      if (this !== context) throw new TypeError('Illegal invocation');
      kept.push(work);
    },
  };
  const answer = onRequestPost(context);
  expect((await answer).status).toBe(204);
  expect(kept).toHaveLength(1);
  await kept[0];
  expect(count('limits', "name = 'stored'")).toBe(1);
});
