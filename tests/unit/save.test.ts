import { expect, test } from '@playwright/test';
import type { DatabaseSync } from 'node:sqlite';
import { onRequestDelete, onRequestPost, onRequestPut } from '../../functions/api/save';
import { onRequestPost as onEvent } from '../../functions/api/diagnostics';
import { SITE } from '../../functions/shared';
import { clean, keyIn, keysOf, linkTo, merge, newKey, type Save, seal, total, unseal, worth, honours, renew, FRESH_ERA } from '../../src/save';
import { database } from './d1';

/* Syncing: how saves are put together and encrypted, and the server side. The game's part is in tests/browser/sync.spec.ts. */

const save = (part: Partial<Save> = {}) => clean({ era: 0, devices: {}, owned: [], done: [], stock: {}, score: 0, metres: 0, streak: 0, runs: [], throws: [], streaks: [], settings: {}, ...part });

test('two saves are put together the same in any order, and doing it again changes nothing', () => {
  const phone = save({ devices: { dphone: [300, 40], dpc: [10, 1] }, owned: ['servo1', 'port1'], done: ['first'], score: 900, metres: 20.5, settings: { volume: [0.5, 10], name: ['Dana', 30] } });
  const pc = save({ devices: { dphone: [250, 30], dpc: [70, 5] }, owned: ['servo1', 'laser1'], done: ['edge'], score: 400, metres: 31, streak: 6, settings: { volume: [0.2, 20], name: ['', 0] } });
  const both = merge(phone, pc);
  expect(both).toEqual(save({
    devices: { dpc: [70, 5], dphone: [300, 40] }, owned: ['laser1', 'port1', 'servo1'], done: ['edge', 'first'],
    score: 900, metres: 31, streak: 6, settings: { name: ['Dana', 30], volume: [0.2, 20] },
  }));
  expect(total(both.devices)).toEqual([370, 45]);
  expect(JSON.stringify(merge(pc, phone))).toBe(JSON.stringify(both));
  expect(merge(both, phone)).toEqual(both);
  expect(merge(merge(both, pc), both)).toEqual(both);
});

test('runs, throws and streaks of two devices are listed together, each once, and the best and newest go along', () => {
  const run = (at: number, score: number) => [at, score, 4, 20, 90, 1] as Save['runs'][number];
  const mine = Array.from({ length: 40 }, (_, i) => run(1000 + i, i < 12 ? 9000 - i : i)), other = [run(2000, 5), run(1039, 39)];
  const a = save({ runs: mine, throws: [[1, 20.5], [2, 30]], streaks: [[5, 3]] }), b = save({ runs: other, throws: [[1, 20.5], [3, 25]], streaks: [[5, 7]] });
  const both = merge(a, b);
  expect(both.runs).toEqual([...mine.slice(0, 10), ...mine.slice(-14), other[0]]);
  expect(both.throws).toEqual([[2, 30], [3, 25], [1, 20.5]]);
  expect(both.streaks).toEqual([[5, 7]]); // It went on after the first save.
  expect(merge(b, a)).toEqual(both);
  expect(merge(both, a)).toEqual(both);
  expect(merge(both, save({ era: 1 }))).toEqual(save({ era: 1 }));
  expect(clean({ runs: [null, 'x', [1], [2, -5, '3', NaN]], throws: 7, streaks: [[1, Infinity]] })).toEqual(save({ runs: [[1, 0, 0, 0, 0, 0], [2, 0, 0, 0, 0, 0]], streaks: [[1, 1e14]] }));
});

test('starting over wins against any progress from before, but not against the settings', () => {
  const old = save({ devices: { dphone: [9000, 900] }, owned: ['servo1'], done: ['first'], score: 9000, settings: { volume: [0.5, 20] } });
  const fresh = save({ era: 1, settings: { volume: [1, 10] } });
  expect(merge(old, fresh)).toEqual(save({ era: 1, settings: { volume: [0.5, 20] } }));
  expect(merge(fresh, old)).toEqual(merge(old, fresh));
});

test('a fresh start keeps the achievements of every device, and a reset after it does not', () => {
  const phone = save({ done: ['first'], owned: ['servo1'], stock: { laser: 3 } });
  const fresh = save({ era: 1, since: 0, done: ['early'] });
  expect(merge(phone, fresh)).toEqual(save({ era: 1, since: 0, done: ['early', 'first'] }));
  expect(merge(fresh, phone)).toEqual(merge(phone, fresh));
  const reset = save({ era: 2, since: 2, done: ['edge'] });
  expect(merge(merge(phone, fresh), reset)).toEqual(reset);
  expect(merge(phone, save({ era: 3, since: 2, done: ['early'] })).done).toEqual(['early']); // Reset in between.
  expect(clean({ era: 4 }).since).toBe(4);
  expect(clean({ era: 1, since: 9 }).since).toBe(1);
});

test('a save from the first release keeps all but Zombie attack, whichever device brings it', () => {
  const upgrades = (n: number) => Array.from({ length: n }, (_, i) => `servo${i}`);
  const old = save({ era: 3, since: 1, devices: { dphone: [9000, 900] }, owned: upgrades(44), done: ['ehs', 'first', 'fly', 'z-max'], score: 9000, metres: 31, streak: 6, runs: [[1, 9000, 20, 300, 900, 44]], throws: [[2, 31]], streaks: [[3, 6]], settings: { volume: [0.5, 20] } });
  const others = { metres: 31, streak: 6, throws: [[2, 31]], streaks: [[3, 6]] } satisfies Partial<Save>;
  expect(renew(old)).toEqual(save({ era: FRESH_ERA, since: 1, done: ['cog', 'early', 'ehs', 'z-max'], ...others, settings: { volume: [0.5, 20] } }));
  expect(renew(renew(old))).toEqual(renew(old));
  // A device that had begun the fresh start by itself, and has played since, loses nothing.
  const played = save({ era: FRESH_ERA, since: 3, devices: { dpc: [27, 3] }, owned: ['servo1'], done: ['edge'] });
  expect(merge(played, renew(old))).toEqual(save({ era: FRESH_ERA, since: 1, devices: { dpc: [27, 3] }, owned: ['servo1'], done: ['cog', 'early', 'edge', 'ehs', 'z-max'], ...others, settings: { volume: [0.5, 20] } }));
  for (const [n, got] of [[16, []], [17, ['early']], [43, ['early']], [44, ['early', 'cog']], [55, ['early', 'cog']]] as const) expect(honours(n), String(n)).toEqual(got);
});

test('of what two devices have in the storeroom, the larger number of each counts', () => {
  expect(merge(save({ stock: { laser: 3, sic: 1 } }), save({ stock: { laser: 2, cryo: 4 } })).stock).toEqual({ cryo: 4, laser: 3, sic: 1 });
  expect(clean({ stock: { laser: 2.9, sic: -1, cryo: '3', XRAY: 4, xray: 1e9 } }).stock).toEqual({ laser: 2, xray: 99 });
});

test('the backup of a device has all its runs, and the richer of two is known in every mode', () => {
  const runs = Array.from({ length: 40 }, (_, i) => [1000 + i, i, 4, 20, 90, 1] as Save['runs'][number]);
  expect(clean({ runs }).runs).toHaveLength(15); // The newest are also the best.
  expect(clean({ runs: [...runs, null, 'x'] }, true).runs).toEqual(runs);
  expect(worth(save())).toBe(0);
  const old = save({ devices: { dhere: [300, 40] }, done: ['first', 'edge'], metres: 20, streak: 4 });
  for (const less of [{ devices: { dhere: [250, 40] } }, { done: ['first'] }, { metres: 19 }, { streak: 3 }] satisfies Partial<Save>[]) expect(worth(save({ ...old, ...less })), JSON.stringify(less)).toBeLessThan(worth(old));
  // What several devices have earned, and a start in one mode against much in the others.
  expect(worth(save({ ...old, devices: { dhere: [200, 0], dpc: [100, 0] } }))).toBe(worth(old));
  expect(worth(save({ devices: { dhere: [30, 5] }, done: ['first'] }))).toBeLessThan(worth(save({ done: ['edge', 'z-max', 'fly'], metres: 41 })));
});

test('a save with anything in it becomes a valid one', () => {
  for (const odd of [null, 7, 'text', [], { devices: 3, owned: 'servo1', settings: [] }]) expect(clean(odd)).toEqual(save());
  expect(clean({
    era: -1, devices: { dphone: [NaN, 1e300, 3], d__proto__: [1, 1], dpc: null }, owned: ['servo1', 'servo1', '<b>', 7], done: { first: 1 },
    score: 1.5, metres: Infinity, streak: null, settings: { name: ['x'.repeat(65), 1], volume: [{}, 1], camera: ['auto', -5], 'a b': [1, 1] },
  })).toEqual(save({ devices: { dpc: [0, 0], dphone: [0, 1e14] }, owned: ['servo1'], score: 1, metres: 1e14, settings: { camera: ['auto', 0] } }));
});

test('only the key in the link opens a save, and the id does not give it away', async () => {
  const key = newKey(), keys = await keysOf(key), link = linkTo(`${SITE}/`, key);
  expect(new URL(link).pathname + new URL(link).search).toBe('/'); // What the browser sends.
  expect(keyIn(new URL(link).hash)).toBe(key);
  for (const other of ['', '#sync=', '#sync=short', `#sync=${key}x`, `#other=${key}`]) expect(keyIn(other)).toBeNull();
  expect(keys.id).toMatch(/^[\w-]{22}$/);
  expect(keys.id).not.toBe(key);
  expect((await keysOf(key)).id).toBe(keys.id);

  const mine = save({ score: 7, settings: { name: ['Dana דנה', 1] } }), sealed = await seal(keys, mine);
  expect(await unseal(keys, sealed)).toEqual(mine);
  expect(await seal(keys, mine)).not.toBe(sealed);
  await expect(unseal(await keysOf(newKey()), sealed)).rejects.toThrow();
  await expect(unseal(keys, sealed.slice(0, -4) + (sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA'))).rejects.toThrow();
});

/* ---------- The server ---------- */

let sqlite: DatabaseSync, DB: any;
test.beforeEach(() => { ({ sqlite, DB } = database()); });
test.afterEach(() => sqlite.close());

const ID = 'a'.repeat(22), OTHER = 'b'.repeat(22);
const data = (letter: string) => letter.repeat(100);
const METHODS = { POST: onRequestPost, PUT: onRequestPut, DELETE: onRequestDelete };
const send = async (method: keyof typeof METHODS, body: unknown, { site = SITE, origin = site, env = { DB } }: { site?: string; origin?: string; env?: { DB?: any } } = {}) => {
  const answer = await METHODS[method]({ env, request: new Request(`${site}/api/save`, { method, headers: { Origin: origin }, body: typeof body === 'string' ? body : JSON.stringify(body) }) });
  return [answer.status, answer.status === 204 ? null : await answer.json()];
};
const rows = (table: string) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

test('a save is stored, loaded, replaced and erased', async () => {
  expect(await send('POST', { id: ID })).toEqual([410, { error: 'no save' }]);
  expect(await send('PUT', { id: ID, version: 0, data: data('a') })).toEqual([200, { version: 1 }]);
  expect(await send('PUT', { id: ID, version: 1, data: data('b') })).toEqual([200, { version: 2 }]);
  expect(await send('POST', { id: ID })).toEqual([200, { version: 2, data: data('b') }]);
  expect(await send('POST', { id: OTHER })).toEqual([410, { error: 'no save' }]);
  expect(await send('DELETE', { id: ID })).toEqual([204, null]);
  expect(await send('POST', { id: ID })).toEqual([410, { error: 'no save' }]);
});

test('a device that was slower gets the save as it is now, and a deleted link stays deleted', async () => {
  await send('PUT', { id: ID, version: 0, data: data('a') });
  await send('PUT', { id: ID, version: 1, data: data('b') });
  expect(await send('PUT', { id: ID, version: 1, data: data('c') })).toEqual([409, { version: 2, data: data('b') }]);
  expect(await send('PUT', { id: ID, version: 0, data: data('c') })).toEqual([409, { version: 2, data: data('b') }]);
  await send('DELETE', { id: ID });
  expect(await send('PUT', { id: ID, version: 2, data: data('c') })).toEqual([410, { error: 'no save' }]);
  expect(rows('saves')).toBe(0);
});

test('the table is added to a database that has the older ones', async () => {
  await onEvent({ env: { DB }, request: new Request(`${SITE}/api/diagnostics`, { method: 'POST', headers: { Origin: SITE }, body: JSON.stringify({ player: '00000000-0000-4000-8000-000000000001', name: 'visit' }) }) });
  sqlite.exec('DROP TABLE saves');
  expect(await send('PUT', { id: ID, version: 0, data: data('a') })).toEqual([200, { version: 1 }]);
  expect(rows('events')).toBe(1);
});

test('bad requests store nothing', async () => {
  const good = { id: ID, version: 0, data: data('a') };
  expect((await send('PUT', good, { origin: 'https://other.example' }))[0]).toBe(403);
  expect((await send('PUT', good, { site: 'https://0123abcd.wafer-games.pages.dev' }))[0]).toBe(403);
  expect((await send('PUT', good, { env: {} }))[0]).toBe(503);
  for (const body of ['{', 'null', { ...good, id: 'me' }, { ...good, id: 7 }, { ...good, version: -1 }, { ...good, version: '0' }, { ...good, version: 0.5 }, { ...good, data: 'short' }, { ...good, data: `${data('a')}<b>` }, { ...good, data: 7 }]) {
    expect((await send('PUT', body))[0], JSON.stringify(body)).toBe(400);
  }
  expect((await send('PUT', { ...good, data: 'a'.repeat(5_001) }))[0]).toBe(400);
  expect((await send('PUT', 'x'.repeat(5_201)))[0]).toBe(413);
  for (const method of ['POST', 'DELETE'] as const) expect((await send(method, { id: "' OR 1=1 --" }))[0]).toBe(400);
  expect(await send('POST', { id: ID })).toEqual([410, { error: 'no save' }]);
});

test('a day has a limit of requests, and one of new links that leaves the others working', async () => {
  await send('PUT', { id: ID, version: 0, data: data('a') });
  sqlite.exec("UPDATE limits SET n = 200 WHERE name = 'links'");
  expect((await send('PUT', { id: OTHER, version: 0, data: data('a') }))[0]).toBe(429);
  expect((await send('PUT', { id: ID, version: 1, data: data('b') }))[0]).toBe(200);
  sqlite.exec("UPDATE limits SET n = 15000 WHERE name = 'saves'");
  expect((await send('POST', { id: ID }))[0]).toBe(429);
  expect(rows('saves')).toBe(1);
});

test('a save can be erased on a day when all requests are used up', async () => {
  await send('PUT', { id: ID, version: 0, data: data('a') });
  const used = () => sqlite.prepare("SELECT n FROM limits WHERE name = 'saves'").get()!.n;
  sqlite.exec("UPDATE limits SET n = 15000 WHERE name = 'saves'");
  expect((await send('POST', { id: ID }))[0]).toBe(429);
  expect((await send('PUT', { id: ID, version: 1, data: data('b') }))[0]).toBe(429);
  expect((await send('DELETE', { id: ID }, { origin: 'https://other.example' }))[0]).toBe(403);
  expect((await send('DELETE', 'x'.repeat(5_201)))[0]).toBe(413);
  expect((await send('DELETE', { id: 'me' }))[0]).toBe(400);
  expect(rows('saves')).toBe(1);
  expect(await send('DELETE', { id: OTHER })).toEqual([204, null]);
  expect(rows('saves')).toBe(1);
  expect(await send('DELETE', { id: ID })).toEqual([204, null]);
  expect(rows('saves')).toBe(0);
  expect(used()).toBe(15000);
});

test('a save that was not used for a year is erased, on a day when someone makes a new link', async () => {
  await send('PUT', { id: ID, version: 0, data: data('a') });
  sqlite.exec('UPDATE saves SET day = day - 366');
  await send('PUT', { id: OTHER, version: 0, data: data('a') });
  expect(rows('saves')).toBe(2); // Once a day is enough.
  sqlite.exec("DELETE FROM limits WHERE name = 'purge'");
  await send('PUT', { id: 'c'.repeat(22), version: 0, data: data('a') });
  expect((await send('POST', { id: ID }))[0]).toBe(410);
  expect((await send('POST', { id: OTHER }))[0]).toBe(200);
});

test('a save with everything in it, from ten devices, fits', async () => {
  const { STOCK_IDS, WEB } = await import('../../src/balance');
  const { BADGES } = await import('../../src/badges');
  const all = (n: typeof WEB): string[] => [n.id, ...n.next.flatMap(all)];
  const full = save({
    devices: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`dabcde${i}`, [123456, 123456]])),
    owned: all(WEB), done: BADGES.map((b) => b.id), stock: Object.fromEntries(STOCK_IDS.map((id) => [id, 29])), score: 1234567, metres: 123.456789, streak: 1234,
    runs: Array.from({ length: 60 }, (_, i) => [1.8e12 + i * 86_400_123, 1234567 - i, 100, 12345, 123456, 190]),
    nights: Array.from({ length: 10 }, (_, i) => [1.8e12 + i * 86_400_123, 123_456 - i, 199_999]),
    throws: Array.from({ length: 10 }, (_, i) => [1.8e12 + i * 86_400_123, 123.45678901234567 - i]), streaks: Array.from({ length: 10 }, (_, i) => [1.8e12 + i * 86_400_123, 1234 - i]),
    settings: { volume: [0.55, 1.8e12], hideTips: [true, 1.8e12], camera: ['overview', 1.8e12], name: ['ש'.repeat(16), 1.8e12], country: ['IL', 1.8e12], board: ['x'.repeat(22), 1.8e12], freshTold: [true, 1.8e12] },
  });
  expect((await seal(await keysOf(newKey()), full)).length).toBeLessThan(4_900); // The server takes 5,000.
});
