import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { onRequestGet, onRequestPost } from '../../functions/api/diagnostics';

/* The server side of the play statistics, with SQLite in memory in place of Cloudflare's D1, which is SQLite too. */

const SITE = 'https://game.example';
class Statement {
  private values: any[] = [];
  constructor(readonly sql: string) {}
  bind(...values: any[]) { this.values = values; return this; }
  run(db: DatabaseSync) { return { results: db.prepare(this.sql).all(...this.values) as Record<string, unknown>[] }; }
}
let sqlite: DatabaseSync, DB: any;
test.beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  DB = {
    prepare: (sql: string) => new Statement(sql),
    batch: async (all: Statement[]) => {
      sqlite.exec('BEGIN');
      try {
        const results = all.map((s) => s.run(sqlite));
        sqlite.exec('COMMIT');
        return results;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
  };
});
test.afterEach(() => sqlite.close());

const ANN = '00000000-0000-4000-8000-000000000001', BOB = '00000000-0000-4000-8000-000000000002';
const nothing = { badges: [], upgrades: [], score: 0, metres: 0, streak: 0 };
const send = async (body: unknown, origin = SITE, env: object = { DB }) => (await onRequestPost({
  env, request: new Request(`${SITE}/api/diagnostics`, { method: 'POST', headers: { Origin: origin }, body: typeof body === 'string' ? body : JSON.stringify(body) }),
})).status;
const ask = (query = '', key = 'secret', env: object = { DB, STATS_KEY: 'secret' }) => onRequestGet({
  env, request: new Request(`${SITE}/api/diagnostics${query}`, { headers: { Authorization: `Bearer ${key}` } }),
});
const read = async (query = '') => await (await ask(query)).json() as Record<string, Record<string, unknown>[]>;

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
  expect(s.totals[0]).toMatchObject({ players: 2, fresh: 2, returned: 0, visits: 2, load: 3, score: 900 });
  expect(s.days).toHaveLength(1);
  expect(s.modes).toEqual(expect.arrayContaining([{ mode: 'defense', players: 1, plays: 1, seconds: 120 }, { mode: 'olympics', players: 1, plays: 0, seconds: 60 }, { mode: 'practice', players: 1, plays: 1, seconds: 60 }]));
  expect(s.runs).toEqual([{ runs: 1, seconds: 100, kills: 20 }]);
  expect(s.waves).toEqual([{ wave: 4, runs: 1 }]);
  expect(s.lots).toEqual([{ lots: 1, best: 30, injured: 1 }]);
  expect(s.counts).toEqual([{ silicon: 20, explosive: 3, ricochet: null, sic: null, bonked: 9, injured: 2 }]);
  expect(s.practice).toEqual([{ thrown: 10, closed: 4 }]);
  expect(s.badges).toEqual(expect.arrayContaining([{ id: 'first', players: 2 }, { id: 'edge', players: 1 }]));
  expect(s.upgrades).toEqual([{ id: 'servo1', players: 1 }]);
  expect(s.devices).toEqual([{ touch: 0, players: 1, slow: 0, fps: 60 }, { touch: 1, players: 1, slow: 1, fps: 20 }]);
  expect(s.shares).toEqual([{ way: 'link', times: 1 }]);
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
  expect(await send('x'.repeat(8_001))).toBe(413);
  expect((await read()).totals[0].players).toBe(0);
  await send({ ...good, mode: 'chess', data: { load: { a: 1 }, long: 'x'.repeat(1000) }, state: { ...nothing, badges: ['first', 'first', '<b>', 7] } });
  const row = sqlite.prepare('SELECT mode, data FROM events').get() as { mode: string; data: string };
  expect(row.mode).toBe('');
  expect(JSON.parse(row.data)).toEqual({ long: 'x'.repeat(300) });
  expect((await read()).badges).toEqual([{ id: 'first', players: 1 }]);
});

test('reading needs the key, and both need to be set up', async () => {
  expect((await ask('', 'wrong')).status).toBe(401);
  expect((await ask('', '', { DB })).status).toBe(503);
  expect((await ask('', 'secret', { STATS_KEY: 'secret' })).status).toBe(503);
  expect(await send({ player: ANN, name: 'visit' }, SITE, {})).toBe(503);
});
