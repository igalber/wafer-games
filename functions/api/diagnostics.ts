/* /api/diagnostics, run by Cloudflare Pages. POST stores one event of a game; GET sums them all up for stats.html; DELETE erases all of a player.
   Needs a D1 database bound as DB, and for reading the secret STATS_KEY. The tables create themselves.
   Neither the IP address nor the browser's name is stored. Anyone can call this address, so the numbers can be forged. */

import { TAKEN_BACK } from '../../src/badges';
import { RELEASE } from '../../src/world';
import { type Database, DAY, fromGame, isOwner, readBody, reply, run, takePlace } from '../shared';

interface Context { request: Request & { cf?: { country?: string } }; env: { DB?: Database; STATS_KEY?: string } }

const NAMES = ['visit', 'play', 'time', 'run', 'lot', 'share', 'error'];
const MODES = ['defense', 'olympics', 'practice'];
/** A real event is under 3,000. */
const MAX_BODY = 4_000;
/** Events stored in a day, from everyone together. Each writes up to 4 rows, and Cloudflare's free plan stops every database of the account after 100,000. */
const DAILY = 14_000;
/** Players erased in a day. Each reads the whole table and writes a row for every event, for which DAILY leaves room. */
const ERASED = 20;
const PLAYER = /^[0-9a-f-]{36}$/;
/** Far above anything the game sends, and far below where a sum of them would overflow, which makes SQLite refuse the whole question. */
const MOST = 1e9;

const number = (v: unknown) => (typeof v === 'number' ? Math.min(Math.max(v, -MOST), MOST) : 0);
/** Ids of achievements or upgrades, as JSON. */
const ids = (v: unknown) => JSON.stringify([...new Set(Array.isArray(v) ? v : [])].filter((s) => typeof s === 'string' && /^[a-z0-9-]{1,24}$/.test(s)).slice(0, 100));
/** The only data that is text. */
const TEXTS = ['way', 'message', 'stack'];
/** Only numbers and known texts, so that nothing unexpected gets into the sums. */
const plain = (v: unknown) => JSON.stringify(Object.fromEntries(Object.entries(Object(v)).slice(0, 20)
  .filter(([k, x]) => typeof x === (TEXTS.includes(k) ? 'string' : 'number'))
  .map(([k, x]) => [k.slice(0, 24), typeof x === 'string' ? x.slice(0, 300) : number(x)])));

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!fromGame(request)) return reply(403, { error: 'origin' });
  if (!env.DB) return reply(503, { error: 'not configured' });
  const body = await readBody(request, MAX_BODY);
  if (body instanceof Response) return body;
  const { player, name, mode } = body;
  if (typeof player !== 'string' || !PLAYER.test(player) || !NAMES.includes(name as string)) return reply(400, { error: 'bad request' });

  const now = Date.now();
  // Missing when the game could not start; what is known from before then stays.
  const state = body.state ? Object(body.state) as Record<string, unknown> : null;
  const release = state?.release === RELEASE ? RELEASE : 0;
  try {
    if (!await takePlace(env.DB, 'events', DAILY)) return reply(429, { error: 'daily limit' });
    await run(env.DB, [
      env.DB.prepare(`INSERT INTO players (id, first, last, country, touch, badges, upgrades, score, metres, streak, release) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET last = excluded.last, country = excluded.country, touch = excluded.touch,
          badges = COALESCE(excluded.badges, badges), upgrades = COALESCE(excluded.upgrades, upgrades),
          score = COALESCE(excluded.score, score), metres = COALESCE(excluded.metres, metres), streak = COALESCE(excluded.streak, streak), release = MAX(release, excluded.release)`)
        .bind(player, now, now, request.cf?.country ?? '', body.touch ? 1 : 0,
          state && ids(state.badges), state && ids(state.upgrades), state && number(state.score), state && number(state.metres), state && number(state.streak), release),
      env.DB.prepare('INSERT INTO events (at, player, name, mode, data) VALUES (?, ?, ?, ?, ?)')
        .bind(now, player, name, MODES.includes(mode as string) ? mode : '', plain(release ? { release, ...Object(body.data) } : body.data)),
    ]);
  } catch (e) {
    console.error('diagnostics', e);
    return reply(502, { error: 'database' });
  }
  return new Response(null, { status: 204 });
}

/** The id is random and known only to the player's browser, so whoever has it may erase what was sent with it. */
export async function onRequestDelete({ request, env }: Context): Promise<Response> {
  if (!fromGame(request)) return reply(403, { error: 'origin' });
  const { DB } = env;
  if (!DB) return reply(503, { error: 'not configured' });
  const body = await readBody(request, 200);
  if (body instanceof Response) return body;
  const { player } = body;
  if (typeof player !== 'string' || !PLAYER.test(player)) return reply(400, { error: 'bad request' });
  try {
    const [known] = await run(DB, [DB.prepare('SELECT 1 FROM players WHERE id = ?').bind(player)]);
    if (known.results.length) {
      if (!await takePlace(DB, 'erase', ERASED)) return reply(429, { error: 'daily limit' });
      await run(DB, [
        DB.prepare('DELETE FROM events WHERE player = ?').bind(player),
        DB.prepare('DELETE FROM players WHERE id = ?').bind(player),
        // SQLite gives the numbers of the last events out again; totals.ts would take the new ones for counted.
        DB.prepare('UPDATE totals SET upto = MIN(upto, (SELECT COALESCE(MAX(rowid), 0) FROM events))'),
      ]);
    }
  } catch (e) {
    console.error('diagnostics', e);
    return reply(502, { error: 'database' });
  }
  return new Response(null, { status: 204 });
}

/** The questions; each gets the start of the period as its only parameter. */
const value = (key: string) => `json_extract(data, '$.${key}')`;
/** For sums and averages. REAL, as a sum of integers may overflow. */
const amount = (key: string) => `CAST(${value(key)} AS REAL)`;
const WEAPONS = ['laser', 'xray', 'litho', 'cryo', 'killall', 'emo', 'lock'];
/** Zombie attack began again with this release, so what tells how it plays counts only from there. Everything else goes on: players, visits, time, wafers, zombies, the other modes. */
const SINCE = `${amount('release')} >= ${RELEASE}`;
/** Waves and numbers of upgrades for which `progress` tells how long it took to get there. */
const WAVES = [5, 10, 15, 20, 30, 40, 50, 60], UPGRADES = [1, 5, 10, 20, 30, 40, 60, 80];
/** Runs are grouped by length: each group begins at one of these minutes and ends at the next. */
const LENGTHS = [30, 20, 15, 10, 5, 3, 2, 1];
const QUERIES = {
  totals: `SELECT COUNT(*) AS players, COALESCE(SUM(first >= ?1), 0) AS fresh,
    (SELECT COUNT(*) FROM (SELECT player FROM events WHERE name = 'visit' AND at >= ?1 GROUP BY player HAVING COUNT(DISTINCT at / ${DAY}) > 1)) AS returned,
    (SELECT COUNT(*) FROM events WHERE name = 'visit' AND at >= ?1) AS visits,
    (SELECT AVG(${amount('load')}) FROM events WHERE name = 'visit' AND at >= ?1) AS load,
    MAX(score) FILTER (WHERE release >= ${RELEASE}) AS score, MAX(metres) AS metres, MAX(streak) AS streak FROM players WHERE last >= ?1`,
  days: `SELECT date(at / 1000, 'unixepoch') AS day, COUNT(DISTINCT player) AS players FROM events WHERE at >= ?1 GROUP BY day ORDER BY day DESC`,
  modes: `SELECT mode, COUNT(DISTINCT player) AS players, SUM(name = 'play') AS plays, COALESCE(SUM(${amount('seconds')}) FILTER (WHERE name = 'time'), 0) AS seconds
    FROM events WHERE mode != '' AND name IN ('play', 'time') AND at >= ?1 GROUP BY mode ORDER BY players DESC`,
  runs: `SELECT COUNT(*) AS runs, AVG(${amount('seconds')}) AS seconds, AVG(${amount('kills')}) AS kills FROM events WHERE name = 'run' AND ${SINCE} AND at >= ?1`,
  waves: `SELECT ${value('wave')} AS wave, COUNT(*) AS runs, AVG(${amount('seconds')}) AS seconds FROM events WHERE name = 'run' AND ${SINCE} AND at >= ?1 GROUP BY wave ORDER BY wave LIMIT 200`,
  lengths: `SELECT CASE ${LENGTHS.map((m) => `WHEN ${amount('seconds')} >= ${m * 60} THEN ${m}`).join(' ')} ELSE 0 END AS minutes, COUNT(*) AS runs
    FROM events WHERE name = 'run' AND ${SINCE} AND at >= ?1 GROUP BY minutes ORDER BY minutes`,
  // Seconds spent in finished runs until a wave was reached, that run included, or until the run that began with so many upgrades.
  // Always counted from a player's first run since the fresh start; the period only chooses who played in it. Whoever began with upgrades brought them from another device, or from runs that were left.
  progress: `SELECT ${[...WAVES.map((n) => `wave${n}`), ...UPGRADES.map((n) => `upgrades${n}`)].map((k) => `AVG(${k}) AS ${k}, COUNT(${k}) AS ${k}_players`).join(', ')} FROM (
      SELECT ${[...WAVES.map((n) => `MIN(total) FILTER (WHERE wave >= ${n}) AS wave${n}`), ...UPGRADES.map((n) => `MIN(total - seconds) FILTER (WHERE upgrades >= ${n}) AS upgrades${n}`)].join(', ')} FROM (
        SELECT player, at, wave, upgrades, seconds, SUM(seconds) OVER sofar AS total, FIRST_VALUE(upgrades) OVER sofar AS began FROM (
          SELECT rowid AS n, player, at, ${['wave', 'upgrades', 'seconds'].map((k) => `${amount(k)} AS ${k}`).join(', ')} FROM events WHERE name = 'run' AND ${SINCE}
        ) WINDOW sofar AS (PARTITION BY player ORDER BY n)
      ) WHERE began = 0 GROUP BY player HAVING MAX(at) >= ?1
    )`,
  // Unfinished runs count too.
  weapons: `SELECT ${WEAPONS.map((w) => `SUM(${amount(w)}) AS ${w}, COUNT(DISTINCT player) FILTER (WHERE ${amount(w)} > 0) AS ${w}_players`).join(', ')}
    FROM events WHERE name = 'time' AND mode = 'defense' AND ${SINCE} AND at >= ?1`,
  lots: `SELECT COUNT(*) AS lots, AVG(${amount('best')}) AS best, AVG(${amount('injured')}) AS injured FROM events WHERE name = 'lot' AND at >= ?1`,
  // Unlike runs and lots, these include games that were not finished. The dummy wafers are in practice.
  counts: `SELECT ${['silicon', 'explosive', 'ricochet', 'sic', 'taiko', 'bonked', 'injured'].map((k) => `SUM(${amount(k)}) AS ${k}`).join(', ')}
    FROM events WHERE name = 'time' AND at >= ?1`,
  practice: `SELECT SUM(${amount('thrown')}) AS thrown, SUM(${amount('closed')}) AS closed FROM events WHERE name = 'time' AND mode = 'practice' AND at >= ?1`,
  badges: `SELECT value AS id, COUNT(*) AS players FROM players, json_each(badges) WHERE last >= ?1 AND (release >= ${RELEASE} OR value NOT IN (${TAKEN_BACK.map((id) => `'${id}'`).join(', ')})) GROUP BY value LIMIT 500`,
  upgrades: `SELECT value AS id, COUNT(*) AS players FROM players, json_each(upgrades) WHERE last >= ?1 AND release >= ${RELEASE} GROUP BY value LIMIT 500`,
  // Grouped before the join: D1 charges for every row read, so the events must not be read again for each player.
  devices: `SELECT touch, COUNT(*) AS players, SUM(fps < 30) AS slow, AVG(fps) AS fps FROM players LEFT JOIN (
      SELECT player, SUM(${amount('fps')} * ${amount('seconds')}) / SUM(${amount('seconds')}) AS fps FROM events WHERE name = 'time' AND at >= ?1 GROUP BY player
    ) ON player = id WHERE last >= ?1 GROUP BY touch ORDER BY touch`,
  countries: `SELECT country, COUNT(*) AS players FROM players WHERE last >= ?1 GROUP BY country ORDER BY players DESC LIMIT 100`,
  shares: `SELECT ${value('way')} AS way, COUNT(*) AS times FROM events WHERE name = 'share' AND at >= ?1 GROUP BY way ORDER BY times DESC LIMIT 20`,
  errors: `SELECT ${value('message')} AS message, COUNT(*) AS times, COUNT(DISTINCT player) AS players, MAX(at) AS last
    FROM events WHERE name = 'error' AND at >= ?1 GROUP BY message ORDER BY last DESC LIMIT 50`,
};

/** `?days=30` looks at the last 30 days; without it, at everything. */
export async function onRequestGet({ request, env }: Context): Promise<Response> {
  if (!env.DB || !env.STATS_KEY) return reply(503, { error: 'not configured' });
  if (!await isOwner(request, env.STATS_KEY)) return reply(401, { error: 'key' });
  const days = Number(new URL(request.url).searchParams.get('days'));
  const since = days > 0 ? Date.now() - days * DAY : 0;
  try {
    const { DB } = env;
    const answers = await run(DB, Object.values(QUERIES).map((sql) => DB.prepare(sql).bind(since)));
    return reply(200, Object.fromEntries(Object.keys(QUERIES).map((name, i) => [name, answers[i].results])));
  } catch (e) {
    console.error('diagnostics', e);
    return reply(502, { error: 'database' });
  }
}
