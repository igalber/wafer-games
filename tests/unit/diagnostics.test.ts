import { expect, test } from '@playwright/test';
import type { DatabaseSync } from 'node:sqlite';
import { onRequestDelete, onRequestGet, onRequestPost } from '../../functions/api/diagnostics';
import { onRequestGet as readTotals } from '../../functions/api/totals';
import { SITE } from '../../functions/shared';
import { DAILY } from '../../functions/upkeep';
import { BADGES } from '../../src/badges';
import { WEB, type WebNode } from '../../src/balance';
import { RELEASE } from '../../src/world';
import { database } from './d1';

/* The server side of the play statistics. */

let sqlite: DatabaseSync, DB: any;
test.beforeEach(() => { ({ sqlite, DB } = database()); });
test.afterEach(() => sqlite.close());

const ANN = '00000000-0000-4000-8000-000000000001', BOB = '00000000-0000-4000-8000-000000000002';
const nothing = { release: RELEASE, badges: [], upgrades: [], score: 0, metres: 0, streak: 0 };
const send = async (body: unknown, origin = SITE, env: object = { DB }) => (await onRequestPost({
  env, request: new Request(`${SITE}/api/diagnostics`, { method: 'POST', headers: { Origin: origin }, body: typeof body === 'string' ? body : JSON.stringify(body) }),
})).status;
const ask = (query = '', key = 'secret', env: object = { DB, STATS_KEY: 'secret' }) => onRequestGet({
  env, request: new Request(`${SITE}/api/diagnostics${query}`, { headers: { Authorization: `Bearer ${key}` } }),
});
const read = async (query = '') => await (await ask(query)).json() as Record<string, Record<string, unknown>[]>;

test('a player is erased with all events, and the totals on the menu go on', async () => {
  const erase = async (player: unknown, origin = SITE) => (await onRequestDelete({ env: { DB }, request: new Request(`${SITE}/api/diagnostics`, { method: 'DELETE', headers: { Origin: origin }, body: JSON.stringify({ player }) }) })).status;
  const totals = async () => (await readTotals({ env: { DB }, request: new Request(`${SITE}/api/totals`) })).json();
  const count = (table: string) => sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n;
  await send({ player: BOB, name: 'visit', state: nothing });
  for (let i = 0; i < 3; i++) await send({ player: ANN, name: 'time', data: { silicon: 5, bonked: 2 }, state: nothing });
  expect(await totals()).toEqual({ shattered: 15, bonked: 6 });
  expect(await erase(ANN, 'https://evil.example')).toBe(403);
  for (const odd of ['', '%', 7, null]) expect(await erase(odd)).toBe(400);
  expect(count('events')).toBe(4);
  expect(await erase(ANN)).toBe(204);
  expect(await erase(ANN)).toBe(204);
  expect([count('events'), count('players')]).toEqual([1, 1]);
  await send({ player: BOB, name: 'time', data: { silicon: 1, bonked: 1 }, state: nothing });
  sqlite.exec('UPDATE totals SET at = at - 61000');
  expect(await totals()).toEqual({ shattered: 16, bonked: 7 });
  expect(await erase(BOB)).toBe(204);
  expect([count('events'), count('players')]).toEqual([0, 0]);
});

test('events are summed up per player, mode and result', async () => {
  expect(await send({ player: ANN, name: 'visit', data: { load: 2 }, state: nothing })).toBe(204);
  await send({ player: ANN, name: 'play', mode: 'defense', state: nothing });
  await send({ player: ANN, name: 'run', mode: 'defense', data: { wave: 4, score: 900, kills: 20, seconds: 100 }, state: { ...nothing, badges: ['first'], upgrades: ['servo1'], score: 900 } });
  await send({ player: ANN, name: 'time', mode: 'defense', data: { seconds: 120, fps: 60, silicon: 12, explosive: 3, bonked: 9 }, state: { ...nothing, badges: ['first', 'edge'], upgrades: ['servo1'], score: 900 } });
  await send({ player: BOB, name: 'visit', touch: true, data: { load: 4 }, state: { ...nothing, badges: ['first'] } });
  await send({ player: BOB, name: 'play', mode: 'practice', touch: true, state: { ...nothing, badges: ['first'] } });
  await send({ player: BOB, name: 'time', mode: 'practice', touch: true, data: { seconds: 60, fps: 20, thrown: 10, closed: 4 }, state: { ...nothing, badges: ['first'] } });
  await send({ player: BOB, name: 'lot', mode: 'olympics', touch: true, data: { best: 30, total: 100, injured: 1 }, state: nothing });
  await send({ player: BOB, name: 'time', mode: 'olympics', touch: true, data: { seconds: 60, fps: 20, silicon: 8, injured: 2 }, state: nothing });
  await send({ player: BOB, name: 'share', touch: true, data: { way: 'link' }, state: { ...nothing, badges: ['first'] } });

  const s = await read();
  expect(s.totals[0]).toMatchObject({ players: 2, fresh: 2, returned: 0, visits: 2, score: 900 });
  expect(s.loads).toEqual([expect.objectContaining({ day: new Date().toISOString().slice(0, 10), mouse3: 1, mouse5: 0, touch3: 0, touch5: 1 })]);
  expect(s.days).toEqual([{ day: new Date().toISOString().slice(0, 10), players: 2, fresh: 2, visits: 2, defense: 120, olympics: 60, practice: 60 }]);
  expect(s.funnel).toEqual([{ visited: 2, played: 2, attacked: 1, runs1: 1, runs3: 0, runs10: 0 }]);
  expect(s.habits).toEqual(expect.arrayContaining([{ touch: 0, minutes: 1, fps: 55, players: 1 }, { touch: 1, minutes: 1, fps: 20, players: 1 }]));
  expect(s.throws).toEqual([{ metres: 30, lots: 1 }]);
  expect(s.hours).toEqual([{ hour: expect.any(Number), visits: 2 }]);
  expect(s.modes).toEqual(expect.arrayContaining([{ mode: 'defense', players: 1, plays: 1, seconds: 120 }, { mode: 'olympics', players: 1, plays: 0, seconds: 60 }, { mode: 'practice', players: 1, plays: 1, seconds: 60 }]));
  expect(s.runs).toEqual([{ runs: 1, seconds: 100, kills: 20 }]);
  expect(s.waves).toEqual([{ wave: 4, runs: 1, seconds: 100 }]);
  expect(s.lots).toEqual([{ lots: 1, best: 30, injured: 1 }]);
  expect(s.counts).toEqual([{ silicon: 20, explosive: 3, ricochet: null, sic: null, taiko: null, bonked: 9, injured: 2 }]);
  expect(s.practice).toEqual([{ thrown: 10, closed: 4 }]);
  expect(s.badges).toEqual(expect.arrayContaining([{ id: 'first', players: 2 }, { id: 'edge', players: 1 }]));
  expect(s.upgrades).toEqual([{ id: 'servo1', players: 1 }]);
  expect(s.devices).toEqual([{ touch: 0, players: 1, slow: 0, fps: 60 }, { touch: 1, players: 1, slow: 1, fps: 20 }]);
  expect(s.shares).toEqual([{ way: 'link', times: 1 }]);
});

test('weapons are summed up, with the players who fired them', async () => {
  const time = (player: string, data: object, mode = 'defense') => send({ player, name: 'time', mode, data: { seconds: 60, fps: 60, silicon: 1, explosive: 1, ricochet: 1, sic: 1, taiko: 1, bonked: 1, ...data }, state: nothing });
  await time(ANN, { laser: 3, xray: 1, litho: 1, cryo: 1, killall: 2, emo: 2, lock: 3 });
  await time(ANN, { laser: 2 });
  await time(BOB, { laser: 1 });
  expect((await read()).weapons).toEqual([{ laser: 6, laser_players: 2, xray: 1, xray_players: 1, litho: 1, litho_players: 1, cryo: 1, cryo_players: 1, killall: 2, killall_players: 1, emo: 2, emo_players: 1, lock: 3, lock_players: 1,
    explosive: 3, explosive_players: 2, ricochet: 3, ricochet_players: 2, sic: 3, sic_players: 2, taiko: 3, taiko_players: 2 }]);
});

test('runs are grouped by length, and the time to each wave and upgrade is added up over the runs of a player', async () => {
  const run = (player: string, wave: number, seconds: number, upgrades: number) => send({ player, name: 'run', mode: 'defense', data: { wave, score: 1, kills: 1, seconds, upgrades }, state: nothing });
  const CAT = '00000000-0000-4000-8000-000000000003';
  await run(ANN, 3, 59, 0);
  await run(BOB, 5, 100, 0);
  await run(ANN, 6, 141, 1);
  await run(ANN, 4, 100, 5);
  await run(ANN, 10, 2000, 5);
  // On a second device, with the upgrades of the first.
  await run(CAT, 20, 900, 30);
  const s = await read();
  expect(s.lengths).toEqual([{ minutes: 0, runs: 1 }, { minutes: 1, runs: 2 }, { minutes: 2, runs: 1 }, { minutes: 15, runs: 1 }, { minutes: 30, runs: 1 }]);
  expect(s.progress).toHaveLength(1);
  expect(s.progress[0]).toMatchObject({
    wave5: 150, wave5_players: 2, wave10: 2300, wave10_players: 1, wave20: null, wave20_players: 0,
    upgrades1: 59, upgrades1_players: 1, upgrades5: 200, upgrades5_players: 1, upgrades10: null, upgrades10_players: 0,
  });
  // Earlier runs still count for whoever played in the period, and nobody else does.
  sqlite.exec(`UPDATE events SET at = at - 40 * 86400000 WHERE player = '${BOB}' OR json_extract(data, '$.wave') < 10`);
  expect((await read('?days=30')).progress[0]).toMatchObject({ wave5: 200, wave5_players: 1, wave10: 2300 });
});

test('runs tell how far each one of a player gets, and what the player does after it', async () => {
  const DAY = 86_400_000, now = Date.now();
  await send({ player: ANN, name: 'visit', state: nothing });
  const run = (player: string, ago: number, wave: number, seconds: number, upgrades: number) => sqlite.prepare("INSERT INTO events VALUES (?, ?, 'run', 'defense', ?)").run(now - ago, player, JSON.stringify({ release: RELEASE, wave, seconds, upgrades }));
  run(ANN, 5 * DAY, 3, 60, 0);
  // Begun one minute after the first one had ended, then 3 hours later, and then 4 days later.
  run(ANN, 5 * DAY - 160_000, 5, 100, 1);
  run(ANN, 5 * DAY - 3 * 3_600_000, 5, 100, 6);
  run(ANN, 1000, 9, 200, 6);
  run(BOB, 3 * DAY, 3, 40, 0);
  const s = await read();
  // The last run of Ann is too young to tell.
  expect(s.after).toEqual([{ wave: 3, runs: 2, again: 1, stopped: 1 }, { wave: 5, runs: 2, again: 0, stopped: 1 }]);
  expect(s.attempts).toEqual([
    { run: 1, players: 2, wave: 3, seconds: 50, better: 0 }, { run: 2, players: 1, wave: 5, seconds: 100, better: 1 },
    { run: 3, players: 1, wave: 5, seconds: 100, better: 0 }, { run: 4, players: 1, wave: 9, seconds: 200, better: 1 },
  ]);
  expect(s.power).toEqual([{ upgrades: 0, runs: 2, wave: 3 }, { upgrades: 1, runs: 1, wave: 5 }, { upgrades: 5, runs: 2, wave: 7 }]);
  expect(s.spread).toEqual([{ under10: 40, under50: 100, under90: 200 }]);
});

test('who stays is told by the days since the first one, and a period is compared with the one before', async () => {
  const DAY = 86_400_000, today = Math.floor(Date.now() / DAY) * DAY;
  await send({ player: ANN, name: 'visit', state: nothing });
  await send({ player: BOB, name: 'visit', state: nothing });
  sqlite.exec(`UPDATE players SET first = ${today - 9 * DAY}; UPDATE players SET last = first + ${3 * DAY} WHERE id = '${BOB}'; UPDATE events SET at = ${today - 6 * DAY} WHERE player = '${BOB}'`);
  sqlite.exec(`INSERT INTO events VALUES (${today - 9 * DAY}, '${BOB}', 'visit', '', '{}')`);
  expect((await read()).retention[0]).toMatchObject({ of3: 2, day3: 2, of5: 2, day5: 1, of7: 2, day7: 1, of14: 0, day14: 0 });
  const week = await read('?days=7');
  // The whole of the first day belongs to the period.
  expect(week.totals[0].visits).toBe(2);
  expect(week.before[0]).toMatchObject({ began: today - 9 * DAY, players: 1, visits: 1, fresh: 2 });
  expect((await read()).before[0]).toMatchObject({ players: 0, visits: 0, fresh: 0 });
});

test('after the fresh start the numbers on runs begin again, and all others go on', async () => {
  // As the first release left the database, without the new column.
  sqlite.exec(`CREATE TABLE players (id TEXT PRIMARY KEY, first INTEGER, last INTEGER, country TEXT, touch INTEGER, badges TEXT, upgrades TEXT, score REAL, metres REAL, streak REAL);
    CREATE TABLE events (at INTEGER, player TEXT, name TEXT, mode TEXT, data TEXT);
    CREATE TABLE totals (id INTEGER PRIMARY KEY, at INTEGER, upto INTEGER, shattered INTEGER, bonked INTEGER);
    CREATE TABLE limits (name TEXT, day INTEGER, n INTEGER, PRIMARY KEY (name, day)) WITHOUT ROWID;
    INSERT INTO players VALUES ('${ANN}', 1, ${Date.now()}, 'IL', 0, '["first","ehs","fly"]', '["servo1","laser1"]', 9000, 30, 4), ('${BOB}', 1, ${Date.now()}, 'IL', 0, '["first","z-max"]', '["servo1"]', 8000, 20, 3)`);
  const old = (name: string, data: object) => sqlite.prepare('INSERT INTO events VALUES (?, ?, ?, ?, ?)').run(Date.now(), ANN, name, 'defense', JSON.stringify(data));
  old('visit', { load: 1 });
  old('run', { wave: 20, score: 9000, kills: 500, seconds: 900, upgrades: 40 });
  old('time', { seconds: 900, fps: 60, silicon: 300, laser: 9, bonked: 500 });
  const empty = await read();
  expect(empty.runs[0].runs).toBe(0);
  expect(empty.totals[0]).toMatchObject({ players: 2, visits: 1, score: null, metres: 30, streak: 4 });

  // A tab that still has the old version open.
  await send({ player: BOB, name: 'run', mode: 'defense', data: { wave: 9, score: 1, kills: 90, seconds: 300, upgrades: 9 }, state: { ...nothing, release: undefined, badges: ['first', 'z-max'], upgrades: ['servo1'], score: 8000, metres: 20 } });
  await send({ player: ANN, name: 'run', mode: 'defense', data: { wave: 5, score: 700, kills: 30, seconds: 100, upgrades: 0 }, state: { ...nothing, badges: ['first', 'ehs'], upgrades: ['port1'], score: 700, metres: 30 } });
  await send({ player: ANN, name: 'time', mode: 'defense', data: { seconds: 100, fps: 60, silicon: 20, laser: 2, bonked: 30 }, state: { ...nothing, badges: ['first', 'ehs'], upgrades: ['port1'], score: 700, metres: 30 } });
  const s = await read();
  expect(s.runs).toEqual([{ runs: 1, seconds: 100, kills: 30 }]);
  expect(s.waves).toEqual([{ wave: 5, runs: 1, seconds: 100 }]);
  expect(s.lengths).toEqual([{ minutes: 1, runs: 1 }]);
  expect(s.progress[0]).toMatchObject({ wave5: 100, wave5_players: 1, wave10_players: 0 });
  expect(s.weapons[0]).toMatchObject({ laser: 2, laser_players: 1 });
  expect(s.upgrades).toEqual([{ id: 'port1', players: 1 }]);
  expect([...s.badges].sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))).toEqual([{ id: 'ehs', players: 1 }, { id: 'first', players: 1 }, { id: 'z-max', players: 1 }]);
  expect(s.totals[0]).toMatchObject({ players: 2, visits: 1, score: 700, metres: 30 });
  expect(s.modes).toEqual([{ mode: 'defense', players: 1, plays: 0, seconds: 1000 }]);
  expect(s.counts[0]).toMatchObject({ silicon: 320, bonked: 530 });
  expect(await (await readTotals({ env: { DB }, request: new Request(`${SITE}/api/totals`) })).json()).toEqual({ shattered: 320, bonked: 530 });
});

test('a period leaves out what is older, and coming back on another day is noticed', async () => {
  await send({ player: ANN, name: 'visit', state: nothing });
  await send({ player: BOB, name: 'visit', state: nothing });
  sqlite.exec('UPDATE events SET at = at - 40 * 86400000');
  sqlite.exec('UPDATE players SET first = first - 40 * 86400000, last = last - 40 * 86400000');
  await send({ player: ANN, name: 'visit', state: nothing });
  expect((await read()).totals[0]).toMatchObject({ players: 2, fresh: 2, returned: 1, visits: 3 });
  expect((await read('?days=30')).totals[0]).toMatchObject({ players: 1, fresh: 0, returned: 0, visits: 1 });
});

test('a game that could not start reports the error and keeps what was known', async () => {
  await send({ player: ANN, name: 'visit', state: { ...nothing, badges: ['first'], score: 50 } });
  await send({ player: ANN, name: 'error', data: { message: 'Error: no WebGL' } });
  const s = await read();
  expect(s.errors[0]).toMatchObject({ message: 'Error: no WebGL', times: 1, players: 1 });
  expect(s.badges).toEqual([{ id: 'first', players: 1 }]);
  expect(s.totals[0].score).toBe(50);
});

test('bad requests store nothing, and odd values are left out', async () => {
  const good = { player: ANN, name: 'visit', state: nothing };
  expect(await send(good, 'https://other.example')).toBe(403);
  for (const body of ['{', 'null', { ...good, player: 'me' }, { ...good, name: 'other' }]) expect(await send(body)).toBe(400);
  expect(await send('x'.repeat(4_001))).toBe(413);
  expect((await read()).totals[0].players).toBe(0);
  await send({ ...good, mode: 'chess', data: { load: { a: 1 }, seconds: '9e999', other: 'text', message: 'x'.repeat(1000) }, state: { ...nothing, badges: ['first', 'first', '<b>', 7] } });
  const row = sqlite.prepare('SELECT mode, data FROM events').get() as { mode: string; data: string };
  expect(row.mode).toBe('');
  expect(JSON.parse(row.data)).toEqual({ release: RELEASE, message: 'x'.repeat(300) });
  expect((await read()).badges).toEqual([{ id: 'first', players: 1 }]);
});

test('reading needs the key, and both need to be set up', async () => {
  expect((await ask('', 'wrong')).status).toBe(401);
  expect((await ask('', '', { DB })).status).toBe(503);
  expect((await ask('', 'secret', { STATS_KEY: 'secret' })).status).toBe(503);
  expect(await send({ player: ANN, name: 'visit' }, SITE, {})).toBe(503);
});

test('a page that was left loading for hours does not count as a loading time', async () => {
  for (const load of [1.7, 60, 60.1, 69_746.5, -1]) await send({ player: ANN, name: 'visit', data: { load }, state: nothing });
  // Out of sight while it loaded.
  await send({ player: ANN, name: 'visit', data: {}, state: nothing });
  const s = await read();
  expect(s.totals[0].visits).toBe(6);
  expect(s.loads).toHaveLength(1);
  const { day, ...counts } = s.loads[0];
  expect(Object.entries(counts).filter(([, n]) => n)).toEqual([['mouse2', 1], ['mouse11', 1]]);
});

test('huge numbers do not break the statistics', async () => {
  const time = (seconds: number) => send({ player: ANN, name: 'time', mode: 'defense', data: { seconds, fps: 60, silicon: seconds }, state: { ...nothing, score: 1e300 } });
  for (const seconds of [9e18, 9e18, -9e18]) expect(await time(seconds)).toBe(204);
  // As stored before there was a limit.
  for (let i = 0; i < 2; i++) sqlite.exec(`INSERT INTO events VALUES (${Date.now()}, '${ANN}', 'time', 'defense', '{"seconds":9000000000000000000,"silicon":9000000000000000000}')`);
  expect((await ask()).status).toBe(200);
  expect((await read()).totals[0].score).toBe(1e9);
});

test('a day takes only so many events, and the next day starts afresh', async () => {
  const visit = () => send({ player: ANN, name: 'visit', state: nothing });
  expect(await visit()).toBe(204);
  sqlite.exec(`UPDATE limits SET n = ${DAILY - 1} WHERE name = 'events'`);
  expect(await visit()).toBe(204);
  expect(await visit()).toBe(429);
  expect((await read()).totals[0].visits).toBe(2);
  sqlite.exec('UPDATE limits SET day = day - 1');
  expect(await visit()).toBe(204);
});

test('other deployments store nothing, even from their own page', async () => {
  const old = 'https://0123abcd.wafer-games.pages.dev';
  const request = new Request(`${old}/api/diagnostics`, { method: 'POST', headers: { Origin: old }, body: JSON.stringify({ player: ANN, name: 'visit' }) });
  expect((await onRequestPost({ env: { DB }, request })).status).toBe(403);
});

test('the event of a player who has everything fits', async () => {
  const all = (n: WebNode): string[] => [n.id, ...n.next.flatMap(all)];
  const state = { release: RELEASE, badges: BADGES.map((b) => b.id), upgrades: all(WEB), score: 1234567, metres: 123.45678901234567, streak: 1234 };
  // Quotes and line breaks take twice the room in JSON.
  expect(await send({ player: ANN, name: 'error', mode: 'defense', data: { message: '"'.repeat(200), stack: '\n'.repeat(300) }, touch: true, state })).toBe(204);
  const s = await read();
  expect(s.badges).toHaveLength(state.badges.length);
  expect(s.upgrades).toHaveLength(state.upgrades.length);
});
