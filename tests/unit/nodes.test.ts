import { expect, test } from '@playwright/test';
import type { DatabaseSync } from 'node:sqlite';
import { onRequestGet, onRequestPost } from '../../functions/api/diagnostics';
import { DAY, SITE } from '../../functions/shared';
import { insights, NODE_NAMES, abilitiesOf, type Stats } from '../../src/insights';
import { RELEASE } from '../../src/world';
import { database } from './d1';

/* The play statistics once players move to other technology nodes. */

let sqlite: DatabaseSync, DB: any;
test.beforeEach(() => { ({ sqlite, DB } = database()); });
test.afterEach(() => sqlite.close());

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ANN = id(1), BOB = id(2);
const state = (upgrades: string[] = [], score = 0, release = RELEASE) => ({ release, badges: [], upgrades, score, metres: 0, streak: 0 });
const send = async (player: string, name: string, data: object = {}, had = state()) => (await onRequestPost({
  env: { DB }, request: new Request(`${SITE}/api/diagnostics`, { method: 'POST', headers: { Origin: SITE }, body: JSON.stringify({ player, name, mode: 'defense', data, state: had }) }),
})).status;
const read = async () => await (await onRequestGet({ env: { DB, STATS_KEY: 'secret' }, request: new Request(`${SITE}/api/diagnostics`, { headers: { Authorization: 'Bearer secret' } }) })).json() as Stats;
/** The questions about waves and upgrades. */
const HARD = ['runs', 'waves', 'lengths', 'progress', 'power', 'spread', 'after', 'attempts'];
const hard = (s: Stats) => Object.fromEntries(HARD.map((k) => [k, s[k]]));

let ago = 10 * DAY;
/** A run that was sent long enough ago for `after` to tell, one hour after the one before. */
async function run(player: string, wave: number, upgrades: number, more: object = {}) {
  await send(player, 'run', { wave, score: wave * 100, kills: wave, seconds: wave * 10, upgrades, ...more });
  ago -= 3_600_000;
  sqlite.prepare('UPDATE events SET at = ? WHERE rowid = (SELECT MAX(rowid) FROM events)').run(Date.now() - ago);
}
/** Two players on 28 nm. */
async function first() {
  ago = 10 * DAY;
  await run(ANN, 3, 0);
  await run(BOB, 5, 0);
  await run(ANN, 8, 12);
  await run(ANN, 31, 70);
}

test('without nodes, and with node 0, there is no table of nodes and the numbers are the same', async () => {
  await first();
  const without = await read();
  expect(without.nodes).toBeUndefined();
  sqlite.exec("UPDATE events SET data = json_set(data, '$.node', 0)");
  const zero = await read();
  expect(zero.nodes).toBeUndefined();
  expect(hard(zero)).toEqual(hard(without));
});

test('a player who moves on leaves the questions on waves and upgrades as they were, and played again', async () => {
  await first();
  const before = await read();
  await run(ANN, 4, 1, { node: 1 });
  await run(ANN, 9, 20, { node: 1 });
  const s = await read();
  // The last run on 28 nm is now followed by another one, so `after` counts it as played again within a day.
  for (const k of HARD.filter((k) => k !== 'after')) expect(s[k], k).toEqual(before[k]);
  expect(before.after.find((r) => r.wave === 31)).toEqual({ wave: 31, runs: 1, again: 0, stopped: 1 });
  expect(s.after.find((r) => r.wave === 31)).toEqual({ wave: 31, runs: 1, again: 0, stopped: 0 });
  expect(s.after).toHaveLength(before.after.length);
  expect(s.nodes).toEqual([
    { node: 0, players: 2, runs: 4, wave: 11.75, best: 31, score: 3100, seconds: 65 },
    { node: 1, players: 1, runs: 2, wave: 6.5, best: 9, score: 900, seconds: 65 },
  ]);
});

test('after going back to 28 nm the runs of a player stay out of those questions', async () => {
  await first();
  await run(ANN, 4, 1, { node: 1 });
  const before = await read();
  await run(ANN, 2, 0, { node: 0 });
  await run(ANN, 40, 90);
  const s = await read();
  for (const k of HARD.filter((k) => k !== 'after')) expect(s[k], k).toEqual(before[k]);
  expect(s.after).toEqual(before.after);
  expect(s.nodes[0]).toMatchObject({ node: 0, runs: 6, best: 40 });
});

test('a run marked as after going back is left out, also without a run on another node', async () => {
  await first();
  const before = await read();
  await run(ANN, 2, 0, { again: 1 });
  await run(ANN, 40, 90);
  const s = await read();
  for (const k of HARD.filter((k) => k !== 'after')) expect(s[k], k).toEqual(before[k]);
  expect(s.nodes).toBeUndefined();
});

test('a period with only later runs still tells nothing wrong about 28 nm', async () => {
  await first();
  sqlite.exec(`UPDATE events SET at = at - ${40 * DAY}`);
  await run(ANN, 4, 1, { node: 1 });
  const s = await (await onRequestGet({ env: { DB, STATS_KEY: 'secret' }, request: new Request(`${SITE}/api/diagnostics?days=30`, { headers: { Authorization: 'Bearer secret' } }) })).json() as Stats;
  expect([s.runs[0].runs, s.waves, s.attempts, s.power]).toEqual([0, [], [], []]);
  expect(s.nodes.map((n) => n.node)).toEqual([1]);
  expect(() => insights(s, 0, abilitiesOf(s, []))).not.toThrow();
});

test('a node that the game does not have is not stored', async () => {
  const odd = [-1, 1.5, NODE_NAMES.length, 1e300, '1', null, [1], { a: 1 }, true];
  for (const node of odd) expect(await send(ANN, 'run', { wave: 3, seconds: 5, node }), JSON.stringify(node)).toBe(204);
  await send(ANN, 'night', { seconds: 5, node: 99 });
  const stored = sqlite.prepare('SELECT data FROM events').all().map((r) => JSON.parse(r.data as string));
  expect(stored.filter((d) => 'node' in d)).toEqual([]);
  const s = await read();
  expect([s.nodes, s.runs[0].runs]).toEqual([undefined, odd.length]);
  await send(ANN, 'night', { seconds: 5, node: 1 });
  expect(sqlite.prepare("SELECT COUNT(*) AS n FROM events WHERE json_extract(data, '$.node') = 1").get()!.n).toBe(1);
});

test('who has unlocked an upgrade still counts after the upgrades are gone', async () => {
  await send(ANN, 'visit', {}, state(['servo1', 'laser1'], 900));
  await send(ANN, 'visit', {}, state(['port1'], 1800));
  await send(BOB, 'visit', {}, state(['servo1']));
  await send(ANN, 'visit', {}, state(['port1'], 1800));
  const s = await read();
  expect(Object.fromEntries(s.upgrades.map((u) => [u.id, u.players]))).toEqual({ servo1: 2, laser1: 1, port1: 1 });
  expect(s.totals[0].score).toBe(1800);
  // A tab that still has a version from before the fresh start open tells only what it has.
  await send(ANN, 'visit', {}, state(['servo1'], 1, 0));
  expect(JSON.parse(sqlite.prepare('SELECT upgrades FROM players WHERE id = ?').get(ANN)!.upgrades as string)).toEqual(['servo1']);
});

test('the list of upgrades from before the fresh start is not added to the new one', async () => {
  await send(ANN, 'visit', {}, state(['laser1'], 0, 0));
  await send(ANN, 'visit', {}, state(['port1']));
  expect((await read()).upgrades).toEqual([{ id: 'port1', players: 1 }]);
});
