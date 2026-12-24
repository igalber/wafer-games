import { expect, test } from '@playwright/test';
import type { DatabaseSync } from 'node:sqlite';
import { onRequestPost } from '../../functions/api/diagnostics';
import { onRequestGet } from '../../functions/api/totals';
import { SITE } from '../../functions/shared';
import { database } from './d1';

/* The public totals on the menu. */

let sqlite: DatabaseSync, DB: any;
test.beforeEach(() => { ({ sqlite, DB } = database()); });
test.afterEach(() => sqlite.close());

const send = (data: object, name = 'time') => onRequestPost({ env: { DB }, request: new Request(`${SITE}/api/diagnostics`, {
  method: 'POST', headers: { Origin: SITE }, body: JSON.stringify({ player: '00000000-0000-4000-8000-000000000001', name, mode: 'defense', data }),
}) });
const ask = (env: object = { DB }, site = SITE) => onRequestGet({ env, request: new Request(`${site}/api/totals`) });
const read = async () => (await ask()).json();
const later = () => sqlite.exec('UPDATE totals SET at = at - 61000');

test('every type of wafer but the dummy ones is added up, and each event only once', async () => {
  await send({ silicon: 12, explosive: 3, ricochet: 2, sic: 1, taiko: 4, bonked: 9 });
  await send({ thrown: 10, closed: 4 });
  await send({ silicon: 50, bonked: 50 }, 'run');
  expect(await read()).toEqual({ shattered: 22, bonked: 9 });
  await send({ silicon: 5, bonked: 1 });
  expect(await read()).toEqual({ shattered: 22, bonked: 9 }); // Kept for a minute.
  later();
  expect(await read()).toEqual({ shattered: 27, bonked: 10 });
  later();
  expect(await read()).toEqual({ shattered: 27, bonked: 10 });
});

test('a database from before the totals, and an empty one', async () => {
  expect(await read()).toEqual({ shattered: 0, bonked: 0 });
  await send({ silicon: 7 });
  sqlite.exec('DROP TABLE totals');
  expect(await read()).toEqual({ shattered: 7, bonked: 0 });
});

test('requests at the same moment do not add the same events twice', async () => {
  await send({ silicon: 7, bonked: 2 });
  expect(await Promise.all([read(), read(), read()])).toEqual(Array(3).fill({ shattered: 7, bonked: 2 }));
});

test('a forged event changes little', async () => {
  await send({ silicon: 1e9, sic: 1e9, bonked: -1e9 });
  await send({ silicon: 1, bonked: 1 });
  expect(await read()).toEqual({ shattered: 2001, bonked: 1 });
});

test('only at the public address, and only with a database', async () => {
  expect((await ask({ DB }, 'https://abc.wafer-games.pages.dev')).status).toBe(403);
  expect((await ask({})).status).toBe(503);
  sqlite.exec('CREATE TABLE totals (id INTEGER)'); // Broken.
  expect((await ask()).status).toBe(502);
});
