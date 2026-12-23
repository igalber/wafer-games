import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { onRequestPost } from '../../functions/api/report';
import { type Database, SITE } from '../../functions/shared';
import { database } from './d1';

/* The server side of Open TFS, with GitHub replaced by a stub. */

const realFetch = globalThis.fetch;
let recent: { created_at: string }[], status: number, created: { title: string; body: string; labels: string[] }[];

test.beforeEach(() => {
  recent = [];
  status = 200;
  created = [];
  globalThis.fetch = async (_url, init) => {
    if (status !== 200) return new Response('', { status });
    if (init?.method !== 'POST') return Response.json(recent);
    created.push(JSON.parse(String(init.body)));
    return Response.json({ number: 7 }, { status: 201 });
  };
});
test.afterEach(() => { globalThis.fetch = realFetch; });

const report = { kind: 'bug', title: 'Wafer stuck', description: 'It hangs', details: 'Wave 3' };
const send = (body: unknown, { site = SITE, origin = site, token = 'token', DB }: { site?: string; origin?: string; token?: string; DB?: Database } = {}) => onRequestPost({
  env: { GITHUB_TOKEN: token, DB },
  request: new Request(`${site}/api/report`, { method: 'POST', headers: { Origin: origin }, body: typeof body === 'string' ? body : JSON.stringify(body) }),
});

test('a report becomes a labelled issue, and the player gets its number', async () => {
  const answer = await send(report);
  expect(answer.status).toBe(201);
  expect(await answer.json()).toEqual({ number: 7 });
  expect(created).toHaveLength(1);
  expect(created[0]).toMatchObject({ title: '[Player] Wafer stuck', labels: ['player-report', 'bug'] });
  expect(created[0].body).toMatch(/^_Sent by an anonymous player/);
  expect(created[0].body).toContain('It hangs');
  expect(created[0].body).toContain('Wave 3');
  await send({ ...report, kind: 'idea' });
  expect(created[1].labels).toEqual(['player-report', 'enhancement']);
});

test('player text cannot leave its code block', async () => {
  await send({ ...report, description: '```\n@someone' });
  expect(created[0].body).toContain('````text\n```\n@someone\n````');
});

test('invisible characters are taken out, and line breaks stay', async () => {
  // Reversed text, a zero-width space, a "tag" letter, an escape sequence.
  await send({ ...report, title: 'Wafer\u202e st\u200buck\u{e0041}', description: 'One\r\nשתיים\n\ttabbed\x1b' });
  expect(created[0].title).toBe('[Player] Wafer stuck');
  expect(created[0].body).toContain('One\nשתיים\n\ttabbed\n```');
});

test('only the public address, which is the one in the page, opens issues', async () => {
  expect(readFileSync('index.html', 'utf8')).toContain(`<meta property="og:url" content="${SITE}/" />`);
  expect((await send(report, { site: 'https://0123abcd.wafer-games.pages.dev' })).status).toBe(403);
  expect(created).toEqual([]);
});

test('bad requests open nothing', async () => {
  expect((await send(report, { origin: 'https://other.example' })).status).toBe(403);
  for (const body of ['{', 'null', { ...report, title: '  ' }]) expect((await send(body)).status).toBe(400);
  expect((await send('x'.repeat(13_000))).status).toBe(413);
  expect(created).toEqual([]);
});

test('at most 30 reports a day', async () => {
  recent = Array(30).fill({ created_at: new Date().toISOString() });
  expect((await send(report)).status).toBe(429);
  expect(created).toEqual([]);
  recent = Array(30).fill({ created_at: new Date(Date.now() - 25 * 3_600_000).toISOString() });
  expect((await send(report)).status).toBe(201);
});

test('at most 30 reports a day, also when they come at the same moment', async () => {
  const { sqlite, DB } = database();
  const answers = await Promise.all(Array.from({ length: 100 }, () => send(report, { DB })));
  expect(created).toHaveLength(30);
  expect(answers.filter((a) => a.status === 429)).toHaveLength(70);
  sqlite.close();
});

test('a refusal by GitHub is reported as a failure', async () => {
  const log = console.error;
  console.error = () => {};
  try {
    status = 401;
    expect((await send(report)).status).toBe(502);
  } finally {
    console.error = log;
  }
});

test('without a token nothing is sent', async () => {
  expect((await send(report, { token: '' })).status).toBe(503);
  expect(created).toEqual([]);
});
