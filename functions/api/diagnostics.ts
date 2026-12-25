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
const WEAPONS = ['laser', 'xray', 'litho', 'cryo', 'killall', 'emo', 'lock'], SPECIAL = ['explosive', 'ricochet', 'sic', 'taiko'];
/** Zombie attack began again with this release, so what tells how it plays counts only from there. Everything else goes on: players, visits, time, wafers, zombies, the other modes. */
const SINCE = `${amount('release')} >= ${RELEASE}`;
/** Waves and numbers of upgrades for which `progress` tells how long it took to get there. */
const WAVES = [5, 10, 15, 20, 30, 40, 50, 60], UPGRADES = [1, 5, 10, 20, 30, 40, 60, 80];
/** Runs are grouped by length: each group begins at one of these minutes and ends at the next. */
const LENGTHS = [30, 20, 15, 10, 5, 3, 2, 1];
/** Days after the first one for which `retention` tells who was still there. */
const LATER = [1, 2, 3, 5, 7, 14, 21, 30, 60, 90];
/** Players are grouped by the minutes they have played, and by their frames per second, like LENGTHS. */
const MINUTES = [180, 60, 30, 15, 5, 1], FPS = [55, 45, 30, 20];
/** The group that `what` belongs to: the first of `starts` that it reaches, or 0. */
const group = (what: string, starts: number[], unit = 1) => `CASE ${starts.map((n) => `WHEN ${what} >= ${n * unit} THEN ${n}`).join(' ')} ELSE 0 END`;
const NOW = "(CAST(strftime('%s', 'now') AS INTEGER) * 1000)";
const secondsOf = (mode: string) => `COALESCE(SUM(${amount('seconds')}) FILTER (WHERE name = 'time' AND mode = '${mode}'), 0) AS ${mode}`;
const QUERIES = {
  totals: `SELECT COUNT(*) AS players, COALESCE(SUM(first >= ?1), 0) AS fresh,
    (SELECT COUNT(*) FROM (SELECT player FROM events WHERE name = 'visit' AND at >= ?1 GROUP BY player HAVING COUNT(DISTINCT at / ${DAY}) > 1)) AS returned,
    (SELECT COUNT(*) FROM events WHERE name = 'visit' AND at >= ?1) AS visits,
    (SELECT AVG(${amount('load')}) FROM events WHERE name = 'visit' AND at >= ?1) AS load,
    MAX(score) FILTER (WHERE release >= ${RELEASE}) AS score, MAX(metres) AS metres, MAX(streak) AS streak FROM players WHERE last >= ?1`,
  // The period of the same length before this one, for comparison, and when the first event of all was. Nothing for all time.
  before: `SELECT MIN(at) AS began, ${NOW} AS now, COUNT(DISTINCT player) FILTER (WHERE earlier) AS players, COUNT(*) FILTER (WHERE earlier AND name = 'visit') AS visits,
    COALESCE(SUM(${amount('seconds')}) FILTER (WHERE earlier AND name = 'time'), 0) AS seconds,
    (SELECT COUNT(*) FROM players WHERE first < ?1 AND first >= 2 * ?1 - ${NOW}) AS fresh
    FROM (SELECT *, at < ?1 AND at >= 2 * ?1 - ${NOW} AS earlier FROM events)`,
  // Grouped before the join; see devices.
  days: `SELECT date(n * 86400, 'unixepoch') AS day, COUNT(*) AS players, COALESCE(SUM(first / ${DAY} = n), 0) AS fresh, SUM(visits) AS visits, ${MODES.map((m) => `SUM(${m}) AS ${m}`).join(', ')} FROM (
      SELECT at / ${DAY} AS n, player, SUM(name = 'visit') AS visits, ${MODES.map(secondsOf).join(', ')} FROM events WHERE at >= ?1 GROUP BY 1, 2
    ) LEFT JOIN players ON id = player GROUP BY n ORDER BY n DESC`,
  // Hours of the week, from Sunday 0:00 in UTC. The first of 1970 was a Thursday.
  hours: `SELECT (at / 3600000 + 96) % 168 AS hour, COUNT(*) AS visits FROM events WHERE name = 'visit' AND at >= ?1 GROUP BY hour ORDER BY hour`,
  // Of those who first came in the period, at least so many days ago: who has been there on that day or later.
  retention: `SELECT ${LATER.map((n) => `COUNT(*) FILTER (WHERE today - began > ${n}) AS of${n}, COUNT(*) FILTER (WHERE today - began > ${n} AND ended - began >= ${n}) AS day${n}`).join(', ')}
    FROM (SELECT first / ${DAY} AS began, last / ${DAY} AS ended, ${NOW} / ${DAY} AS today FROM players WHERE first >= ?1)`,
  // How far players get, each step a part of the one before. Not about how it plays, so runs of the first release count.
  funnel: `SELECT COUNT(*) AS visited, COALESCE(SUM(plays + runs > 0), 0) AS played, COALESCE(SUM(attacks + runs > 0), 0) AS attacked, ${[1, 3, 10].map((n) => `COALESCE(SUM(runs >= ${n}), 0) AS runs${n}`).join(', ')} FROM (
      SELECT player, SUM(name = 'play') AS plays, SUM(name = 'play' AND mode = 'defense') AS attacks, SUM(name = 'run') AS runs FROM events WHERE name IN ('visit', 'play', 'run') AND at >= ?1 GROUP BY player
    )`,
  // Players by time played and frame rate.
  habits: `SELECT touch, ${group('seconds', MINUTES, 60)} AS minutes, CASE WHEN fps IS NULL THEN NULL ELSE ${group('fps', FPS)} END AS fps, COUNT(*) AS players FROM (
      SELECT player, SUM(${amount('seconds')}) AS seconds, SUM(${amount('fps')} * ${amount('seconds')}) / SUM(${amount('seconds')}) AS fps FROM events WHERE name = 'time' AND at >= ?1 GROUP BY player
    ) JOIN players ON id = player GROUP BY 1, 2, 3`,
  modes: `SELECT mode, COUNT(DISTINCT player) AS players, SUM(name = 'play') AS plays, COALESCE(SUM(${amount('seconds')}) FILTER (WHERE name = 'time'), 0) AS seconds
    FROM events WHERE mode != '' AND name IN ('play', 'time') AND at >= ?1 GROUP BY mode ORDER BY players DESC`,
  runs: `SELECT COUNT(*) AS runs, AVG(${amount('seconds')}) AS seconds, AVG(${amount('kills')}) AS kills FROM events WHERE name = 'run' AND ${SINCE} AND at >= ?1`,
  waves: `SELECT ${value('wave')} AS wave, COUNT(*) AS runs, AVG(${amount('seconds')}) AS seconds FROM events WHERE name = 'run' AND ${SINCE} AND at >= ?1 GROUP BY wave ORDER BY wave LIMIT 200`,
  lengths: `SELECT ${group(amount('seconds'), LENGTHS, 60)} AS minutes, COUNT(*) AS runs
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
  // Whether upgrades help: how far runs get that begin with so many.
  power: `SELECT ${group(amount('upgrades'), [...UPGRADES].reverse())} AS upgrades, COUNT(*) AS runs, AVG(${amount('wave')}) AS wave FROM events WHERE name = 'run' AND ${SINCE} AND at >= ?1 GROUP BY 1 ORDER BY 1`,
  // The length that a tenth, half and nine tenths of the runs stay under.
  spread: `SELECT ${[10, 50, 90].map((n) => `MIN(seconds) FILTER (WHERE place * 100 >= runs * ${n}) AS under${n}`).join(', ')} FROM (
      SELECT seconds, ROW_NUMBER() OVER (ORDER BY seconds) AS place, COUNT(*) OVER () AS runs FROM (SELECT ${amount('seconds')} AS seconds FROM events WHERE name = 'run' AND ${SINCE} AND at >= ?1)
    )`,
  // How hard it feels: what players do after a run that ended in a wave. `again`: they began the next one within 5 minutes; `stopped`: they finished none within a day.
  // Only runs that are more than a day old, as nobody knows yet about the others.
  after: `SELECT wave, COUNT(*) AS runs, COALESCE(SUM(next - length - at < 300000), 0) AS again, SUM(next IS NULL OR next - at > ${DAY}) AS stopped FROM (
      SELECT at, ${amount('wave')} AS wave, LEAD(at) OVER later AS next, LEAD(${amount('seconds')}) OVER later * 1000 AS length FROM events WHERE name = 'run' AND ${SINCE} WINDOW later AS (PARTITION BY player ORDER BY rowid)
    ) WHERE at >= ?1 AND at < ${NOW} - ${DAY} GROUP BY wave ORDER BY wave LIMIT 200`,
  // The progression curve: the first run of a player, the second, and so on; `better` are those that got further than all before. Whoever began with upgrades is left out, as in progress.
  attempts: `SELECT n AS run, COUNT(*) AS players, AVG(wave) AS wave, AVG(seconds) AS seconds, COALESCE(SUM(wave > best), 0) AS better FROM (
      SELECT at, wave, seconds, ROW_NUMBER() OVER sofar AS n, FIRST_VALUE(upgrades) OVER sofar AS began, MAX(wave) OVER (PARTITION BY player ORDER BY id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS best FROM (
        SELECT rowid AS id, player, at, ${['wave', 'upgrades', 'seconds'].map((k) => `${amount(k)} AS ${k}`).join(', ')} FROM events WHERE name = 'run' AND ${SINCE}
      ) WINDOW sofar AS (PARTITION BY player ORDER BY id)
    ) WHERE began = 0 AND at >= ?1 AND n <= 50 GROUP BY n ORDER BY n`,
  // Unfinished runs count too.
  weapons: `SELECT ${[...WEAPONS, ...SPECIAL].map((w) => `SUM(${amount(w)}) AS ${w}, COUNT(DISTINCT player) FILTER (WHERE ${amount(w)} > 0) AS ${w}_players`).join(', ')}
    FROM events WHERE name = 'time' AND mode = 'defense' AND ${SINCE} AND at >= ?1`,
  lots: `SELECT COUNT(*) AS lots, AVG(${amount('best')}) AS best, AVG(${amount('injured')}) AS injured FROM events WHERE name = 'lot' AND at >= ?1`,
  // The longest throw of each lot, in steps of 5 m. Nobody throws 200 m.
  throws: `SELECT CAST(${amount('best')} / 5 AS INTEGER) * 5 AS metres, COUNT(*) AS lots FROM events WHERE name = 'lot' AND ${amount('best')} >= 0 AND ${amount('best')} < 200 AND at >= ?1 GROUP BY 1 ORDER BY 1`,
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

/** `?days=30` looks at today and the 29 days before it (in UTC), so that only the last day is not whole; without it, at everything. */
export async function onRequestGet({ request, env }: Context): Promise<Response> {
  if (!env.DB || !env.STATS_KEY) return reply(503, { error: 'not configured' });
  if (!await isOwner(request, env.STATS_KEY)) return reply(401, { error: 'key' });
  const days = Number(new URL(request.url).searchParams.get('days'));
  const since = days > 0 ? Math.max(0, (Math.floor(Date.now() / DAY) - Math.ceil(days) + 1) * DAY) : 0;
  try {
    const { DB } = env;
    const answers = await run(DB, Object.values(QUERIES).map((sql) => DB.prepare(sql).bind(since)));
    return reply(200, Object.fromEntries(Object.keys(QUERIES).map((name, i) => [name, answers[i].results])));
  } catch (e) {
    console.error('diagnostics', e);
    return reply(502, { error: 'database' });
  }
}
