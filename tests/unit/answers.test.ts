import { expect, test } from '@playwright/test';
import type { DatabaseSync } from 'node:sqlite';
import { DAY, run } from '../../functions/shared';
import { sumUp } from '../../functions/sums';
import { crowd, settle } from './crowd';
import { database } from './d1';
import { NOW, QUERIES } from './questions';

/* The answer for the statistics page is the same as that of the questions it was first made of. */

let sqlite: DatabaseSync, DB: any;
const now = Math.floor(Date.now() / 1000) * 1000, today = Math.floor(now / DAY) * DAY;
test.beforeEach(async () => {
  ({ sqlite, DB } = database());
  await run(DB, [DB.prepare('SELECT 1 FROM players')]); // Makes the tables.
});
test.afterEach(() => sqlite.close());
const index = () => sqlite.exec(`CREATE INDEX events_player ON events (player, at / ${DAY})`);

type Rows = Record<string, unknown>[];
/** Sums of the same numbers in another order differ in the last digits. */
const rounded = (rows: Rows) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(12)) : v])));
const inOrder = (rows: Rows) => rounded(rows).map((r) => JSON.stringify(r)).sort();
const before = (since: number) => Object.fromEntries(Object.entries(QUERIES).map(([name, sql]) => [name, sqlite.prepare(sql.replaceAll(NOW, String(now))).all(since) as Rows]));
/** Everything that is ordered by the old questions has to be in that order still, but for those that are equal in it. */
const ORDERED: Record<string, string> = { days: 'day', loads: 'day', hours: 'hour', modes: 'players', waves: 'wave', lengths: 'minutes', dawns: 'minutes', power: 'upgrades', after: 'wave', attempts: 'run', throws: 'metres', devices: 'touch', countries: 'players', shares: 'times', errors: 'last' };

function compare(old: Record<string, Rows>, answer: Record<string, Rows>) {
  expect(Object.keys(answer)).toEqual(Object.keys(old));
  for (const name of Object.keys(old)) {
    expect(inOrder(answer[name]), name).toEqual(inOrder(old[name]));
    if (ORDERED[name]) expect(answer[name].map((r) => r[ORDERED[name]]), name).toEqual(old[name].map((r) => r[ORDERED[name]]));
  }
}

for (const [seed, players, days] of [[1, 400, 200], [2, 150, 20], [3, 3, 2]]) {
  test(`the numbers are those of the old questions, for ${players} players`, async () => {
    const made = crowd(players, days, now, seed);
    settle(sqlite, made);
    expect(made.events.length).toBeGreaterThan(players * 3);
    const periods = [0, 1, 7, 30, 90].map((n) => (n ? today - (n - 1) * DAY : 0));
    for (const since of periods) compare(before(since), (await sumUp(DB, since, now)).stats);
    index();
    for (const since of periods) compare(before(since), (await sumUp(DB, since, now)).stats);
  });
}

test('an empty database gives the same answer too', async () => {
  for (const since of [0, today]) compare(before(since), (await sumUp(DB, since, now)).stats);
});

test('players who are to be erased are left out as if they were gone already', async () => {
  settle(sqlite, crowd(200, 60, now));
  index();
  const chosen = "(SELECT id FROM players WHERE id LIKE '%3' OR id LIKE '%8')";
  sqlite.exec(`UPDATE players SET erased = 1 WHERE id IN ${chosen}`);
  const periods = [0, today - 29 * DAY], hidden: Record<string, Rows>[] = [];
  for (const since of periods) hidden.push((await sumUp(DB, since, now)).stats);
  sqlite.exec(`DELETE FROM events WHERE player IN ${chosen}; DELETE FROM players WHERE erased`);
  periods.forEach((since, i) => compare(before(since), hidden[i]));
});

test('the events are read twice, once along the index, and within what D1 allows', async () => {
  settle(sqlite, crowd(50, 30, now));
  index();
  const asked: string[] = [];
  await sumUp({ prepare: (sql: string) => { asked.push(sql); return DB.prepare(sql); }, batch: DB.batch }, 0, now);
  const plan = asked.flatMap((sql) => (sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((r) => r.detail));
  expect(plan.filter((p) => /\b(SCAN|SEARCH) events\b/.test(p))).toEqual(['SCAN events USING INDEX events_player', 'SCAN events']);
  for (const sql of asked) {
    expect(sql.length).toBeLessThan(100_000);
    expect(sqlite.prepare(sql).columns().length).toBeLessThanOrEqual(100);
    expect(sql).not.toMatch(/\b(UNION|EXCEPT|INTERSECT)\b/);
    // The tables made on the way count as well.
    for (const [, name] of sql.matchAll(/(\w+) AS MATERIALIZED/g)) {
      const upTo = sql.slice(0, sql.lastIndexOf(') SELECT'));
      expect(sqlite.prepare(`${upTo}) SELECT * FROM ${name}`).columns().length, name).toBeLessThanOrEqual(100);
    }
  }
});
