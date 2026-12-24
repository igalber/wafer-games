import { expect, test } from '@playwright/test';
import type { DatabaseSync } from 'node:sqlite';
import { onRequestDelete, onRequestGet, onRequestPost } from '../../functions/api/board';
import { onRequestGet as listPlayers, onRequestPost as moderate } from '../../functions/api/moderate';
import { DAY, SITE } from '../../functions/shared';
import { isBossWave, wavePlan } from '../../src/balance';
import { acceptCountry, COUNTRIES, flagOf } from '../../src/countries';
import { nameProblem } from '../../src/names';
import { aliasOf, boardId, possible, weekOf } from '../../src/world';
import { database } from './d1';

/* The World board: what it accepts, what it shows, and that everything can be taken off it again. */

let sqlite: DatabaseSync, DB: any;
test.beforeEach(() => { ({ sqlite, DB } = database()); });
test.afterEach(() => sqlite.close());

const A = 'a'.repeat(22), B = 'b'.repeat(22), week = weekOf(Date.now());
const post = (part: object = {}, headers: Record<string, string> = { Origin: SITE }, env: object = { DB }) => onRequestPost({ env, request: new Request(`${SITE}/api/board`, {
  method: 'POST', headers, body: JSON.stringify({ key: A, name: 'Dana', country: 'IL', mode: 'olympics', week, now: [20], ever: [30], ...part }),
}) });
const leave = (key: unknown, headers: Record<string, string> = { Origin: SITE }) => onRequestDelete({ env: { DB }, request: new Request(`${SITE}/api/board`, { method: 'DELETE', headers, body: JSON.stringify({ key }) }) });
const read = async (span = 'week') => (await onRequestGet({ env: { DB }, request: new Request(`${SITE}/api/board?span=${span}`) })).json();
const count = (table: string) => Number(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n);
const bonkedBefore = (wave: number) => Array.from({ length: wave - 1 }, (_, i) => wavePlan(i + 1).count + (isBossWave(i + 1) ? 1 : 0)).reduce((a, b) => a + b, 0);

test('only results that the game can give are accepted', () => {
  expect(possible('defense', [60, 1, 3])).toBe(true);
  for (const wave of [2, 11, 26]) {
    const kills = bonkedBefore(wave);
    expect(possible('defense', [kills * 20, wave, kills]), `wave ${wave}`).toBe(true);
    expect(possible('defense', [kills * 20, wave, kills - 1]), 'an earlier wave was not cleared').toBe(false);
    expect(possible('defense', [kills * 9, wave, kills]), 'less than each zombie gives').toBe(false);
    expect(possible('defense', [kills * 2000, wave, kills])).toBe(false);
    expect(possible('defense', [kills * 60, wave, kills * 9])).toBe(false);
  }
  for (const odd of [null, 'x', [], [1e9, 5, 40], [100, 1.5, 4], [100, 61, 1e6], [NaN, 1, 3], [60, 1], [60, 1, 3, 4], ['60', 1, 3]]) expect(possible('defense', odd), String(odd)).toBe(false);
  expect(possible('olympics', [89.3])).toBe(true);
  for (const odd of [[0], [-1], [95.1], [Infinity], [20, 1], 20]) expect(possible('olympics', odd), String(odd)).toBe(false);
});

test('weeks start on Monday', () => {
  const at = (s: string) => weekOf(Date.parse(s));
  expect(at('2026-12-28T00:00Z')).toBe(at('2026-12-27T23:59Z') + 1);
  expect(at('2027-01-03T23:59Z')).toBe(at('2026-12-28T00:00Z'));
});

test('the best of a player is shown, by week and of all time, with no id or key', async () => {
  expect(await read()).toEqual({ defense: [], olympics: [] });
  expect((await post()).status).toBe(204);
  await post({ now: [10], ever: [12] }); // Nothing better.
  await post({ key: B, name: '', country: '', now: null, ever: [40.5] });
  await post({ mode: 'defense', now: [60, 1, 3], ever: [60, 1, 3] });
  expect(await read()).toEqual({ defense: [{ name: 'Dana', country: 'IL', value: 60, wave: 1 }], olympics: [{ name: 'Dana', country: 'IL', value: 20, wave: 0 }] });
  const alias = aliasOf(await boardId(B));
  expect(nameProblem(alias)).toBe('');
  expect((await read('all') as any).olympics).toEqual([{ name: alias, country: '', value: 40.5, wave: 0 }, { name: 'Dana', country: 'IL', value: 30, wave: 0 }]);
  await post({ name: 'Dana K', country: 'FR', ever: [30] }); // A new name counts for all of the player's results.
  expect((await read() as any).defense[0]).toMatchObject({ name: 'Dana K', country: 'FR' });
  expect(JSON.stringify(sqlite.prepare('SELECT * FROM board_players').all())).not.toContain(A);
});

test('results of another week do not get into this one', async () => {
  await post({ week: week - 1 });
  expect(await read()).toEqual({ defense: [], olympics: [] });
  expect((await read('all') as any).olympics).toHaveLength(1);
});

test('hostile requests are refused and write nothing', async () => {
  expect((await post({}, {})).status).toBe(403);
  expect((await post({}, { Origin: 'https://evil.example' })).status).toBe(403);
  expect((await post({}, undefined, {})).status).toBe(503);
  for (const part of [{ key: 'short' }, { key: 7 }, { name: 'Shit' }, { name: '<b>x</b>' }, { name: 'Dana ' }, { name: null }, { name: 'D'.repeat(17) }, { country: 'il' }, { country: 'XX' }, { country: 3 }, { mode: 'practice' }, { ever: [500] }, { now: [500] }, { now: undefined }])
    expect((await post(part)).status, JSON.stringify(part)).toBe(400);
  expect((await post({ more: 'x'.repeat(600) })).status).toBe(413);
  expect((await leave('short')).status).toBe(400);
  expect((await leave(A, {})).status).toBe(403);
  expect(sqlite.prepare('SELECT name FROM sqlite_master').all()).toEqual([]);
});

test('leaving erases everything of that player and of nobody else', async () => {
  await post();
  await post({ mode: 'defense', now: [60, 1, 3], ever: [60, 1, 3] });
  await post({ key: B, name: 'Noa' });
  expect((await leave(A)).status).toBe(204);
  expect(await read('all')).toEqual({ defense: [], olympics: [{ name: 'Noa', country: 'IL', value: 30, wave: 0 }] });
  expect([count('board_players'), count('board')]).toEqual([1, 2]);
  expect((await leave(A)).status).toBe(204); // Another synced device says so too.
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
  sqlite.exec("UPDATE limits SET n = 800 WHERE name = 'board'");
  expect((await post({ ever: [50] })).status).toBe(429);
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
  expect(rest).toEqual({ name: 'Dana', country: 'IL', hidden: 0, score: null, metres: 30 });
  expect((await hide({ id, hidden: true }, { Origin: SITE })).status).toBe(401);
  expect((await hide({ id: "' OR 1=1", hidden: true })).status).toBe(400);
  expect((await hide({ id, hidden: true })).status).toBe(204);
  await post({ now: [50], ever: [50] });
  expect(await read('all')).toEqual({ defense: [], olympics: [] });
  await hide({ id, hidden: false });
  expect((await read('all') as any).olympics).toHaveLength(1);
});

test('flags are the ones of the list, and all have an English name', () => {
  expect(flagOf('IL')).toBe('🇮🇱');
  expect(new Set(COUNTRIES).size).toBe(COUNTRIES.length);
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  for (const code of COUNTRIES) expect(names.of(code), code).not.toBe(code);
  expect([acceptCountry('FR'), acceptCountry('fr'), acceptCountry('ZZ'), acceptCountry(null)]).toEqual(['FR', '', '', '']);
});
