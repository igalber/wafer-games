/* /api/diagnostics, run by Cloudflare Pages. POST stores one event of a game; GET sums them all up for stats.html.
   Needs a D1 database bound as DB, and for reading the secret STATS_KEY. The tables create themselves.
   Neither the IP address nor the browser's name is stored. Anyone can call this address, so the numbers can be forged. */

interface Statement { bind(...values: unknown[]): Statement }
interface Database {
  prepare(sql: string): Statement;
  /** Runs all of them in one transaction. */
  batch(statements: Statement[]): Promise<{ results: Record<string, unknown>[] }[]>;
}
interface Context { request: Request & { cf?: { country?: string } }; env: { DB?: Database; STATS_KEY?: string } }

const SCHEMA = [
  // What a player has reached, as of the last event.
  `CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, first INTEGER, last INTEGER, country TEXT, touch INTEGER,
    badges TEXT, upgrades TEXT, score REAL, metres REAL, streak REAL)`,
  // data is a JSON object, with what src/diagnostics.ts sends for that name.
  'CREATE TABLE IF NOT EXISTS events (at INTEGER, player TEXT, name TEXT, mode TEXT, data TEXT)',
];
const NAMES = ['visit', 'play', 'time', 'run', 'lot', 'share', 'error'];
const MODES = ['defense', 'olympics', 'practice'];
const MAX_BODY = 8_000;
const DAY = 86_400_000;

const reply = (status: number, body: object) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** Runs the statements, and creates the tables first if they are not there yet. */
async function run(db: Database, statements: Statement[]) {
  try {
    return await db.batch(statements);
  } catch (e) {
    if (!String(e).includes('no such table')) throw e;
    await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    return db.batch(statements);
  }
}

const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
/** Ids of achievements or upgrades, as JSON. */
const ids = (v: unknown) => JSON.stringify([...new Set(Array.isArray(v) ? v : [])].filter((s) => typeof s === 'string' && /^[a-z0-9-]{1,24}$/.test(s)).slice(0, 100));
/** Only plain values, so that nothing unexpected gets into the sums. */
const plain = (v: unknown) => JSON.stringify(Object.fromEntries(Object.entries(Object(v)).slice(0, 12)
  .filter(([, x]) => typeof x === 'string' || Number.isFinite(x))
  .map(([k, x]) => [k.slice(0, 24), typeof x === 'string' ? x.slice(0, 300) : x])));

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply(403, { error: 'origin' });
  if (!env.DB) return reply(503, { error: 'not configured' });
  if (Number(request.headers.get('Content-Length')) > MAX_BODY) return reply(413, { error: 'too long' });
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return reply(413, { error: 'too long' });
    body = Object(JSON.parse(raw));
  } catch {
    return reply(400, { error: 'bad request' });
  }
  const { player, name, mode } = body;
  if (typeof player !== 'string' || !/^[0-9a-f-]{36}$/.test(player) || !NAMES.includes(name as string)) return reply(400, { error: 'bad request' });

  const now = Date.now();
  // Missing when the game could not start; what is known from before then stays.
  const state = body.state ? Object(body.state) as Record<string, unknown> : null;
  try {
    await run(env.DB, [
      env.DB.prepare(`INSERT INTO players (id, first, last, country, touch, badges, upgrades, score, metres, streak) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET last = excluded.last, country = excluded.country, touch = excluded.touch,
          badges = COALESCE(excluded.badges, badges), upgrades = COALESCE(excluded.upgrades, upgrades),
          score = COALESCE(excluded.score, score), metres = COALESCE(excluded.metres, metres), streak = COALESCE(excluded.streak, streak)`)
        .bind(player, now, now, request.cf?.country ?? '', body.touch ? 1 : 0,
          state && ids(state.badges), state && ids(state.upgrades), state && number(state.score), state && number(state.metres), state && number(state.streak)),
      env.DB.prepare('INSERT INTO events (at, player, name, mode, data) VALUES (?, ?, ?, ?, ?)')
        .bind(now, player, name, MODES.includes(mode as string) ? mode : '', plain(body.data)),
    ]);
  } catch (e) {
    console.error('diagnostics', e);
    return reply(502, { error: 'database' });
  }
  return new Response(null, { status: 204 });
}

/** The questions; each gets the start of the period as its only parameter. */
const value = (key: string) => `json_extract(data, '$.${key}')`;
const QUERIES = {
  totals: `SELECT COUNT(*) AS players, COALESCE(SUM(first >= ?1), 0) AS fresh,
    (SELECT COUNT(*) FROM (SELECT player FROM events WHERE name = 'visit' AND at >= ?1 GROUP BY player HAVING COUNT(DISTINCT at / ${DAY}) > 1)) AS returned,
    (SELECT COUNT(*) FROM events WHERE name = 'visit' AND at >= ?1) AS visits,
    (SELECT AVG(${value('load')}) FROM events WHERE name = 'visit' AND at >= ?1) AS load,
    MAX(score) AS score, MAX(metres) AS metres, MAX(streak) AS streak FROM players WHERE last >= ?1`,
  days: `SELECT date(at / 1000, 'unixepoch') AS day, COUNT(DISTINCT player) AS players FROM events WHERE at >= ?1 GROUP BY day ORDER BY day DESC`,
  modes: `SELECT mode, COUNT(DISTINCT player) AS players, SUM(name = 'play') AS plays, COALESCE(SUM(${value('seconds')}) FILTER (WHERE name = 'time'), 0) AS seconds
    FROM events WHERE mode != '' AND name IN ('play', 'time') AND at >= ?1 GROUP BY mode ORDER BY players DESC`,
  runs: `SELECT COUNT(*) AS runs, AVG(${value('seconds')}) AS seconds, AVG(${value('kills')}) AS kills FROM events WHERE name = 'run' AND at >= ?1`,
  waves: `SELECT ${value('wave')} AS wave, COUNT(*) AS runs FROM events WHERE name = 'run' AND at >= ?1 GROUP BY wave ORDER BY wave LIMIT 200`,
  lots: `SELECT COUNT(*) AS lots, AVG(${value('best')}) AS best, AVG(${value('injured')}) AS injured FROM events WHERE name = 'lot' AND at >= ?1`,
  // Unlike runs and lots, these include games that were not finished. The dummy wafers are in practice.
  counts: `SELECT ${['silicon', 'explosive', 'ricochet', 'sic', 'bonked', 'injured'].map((k) => `SUM(${value(k)}) AS ${k}`).join(', ')}
    FROM events WHERE name = 'time' AND at >= ?1`,
  practice: `SELECT SUM(${value('thrown')}) AS thrown, SUM(${value('closed')}) AS closed FROM events WHERE name = 'time' AND mode = 'practice' AND at >= ?1`,
  badges: `SELECT value AS id, COUNT(*) AS players FROM players, json_each(badges) WHERE last >= ?1 GROUP BY value LIMIT 500`,
  upgrades: `SELECT value AS id, COUNT(*) AS players FROM players, json_each(upgrades) WHERE last >= ?1 GROUP BY value LIMIT 500`,
  // Grouped before the join: D1 charges for every row read, so the events must not be read again for each player.
  devices: `SELECT touch, COUNT(*) AS players, SUM(fps < 30) AS slow, AVG(fps) AS fps FROM players LEFT JOIN (
      SELECT player, SUM(${value('fps')} * ${value('seconds')}) / SUM(${value('seconds')}) AS fps FROM events WHERE name = 'time' AND at >= ?1 GROUP BY player
    ) ON player = id WHERE last >= ?1 GROUP BY touch ORDER BY touch`,
  countries: `SELECT country, COUNT(*) AS players FROM players WHERE last >= ?1 GROUP BY country ORDER BY players DESC LIMIT 100`,
  shares: `SELECT ${value('way')} AS way, COUNT(*) AS times FROM events WHERE name = 'share' AND at >= ?1 GROUP BY way ORDER BY times DESC LIMIT 20`,
  errors: `SELECT ${value('message')} AS message, COUNT(*) AS times, COUNT(DISTINCT player) AS players, MAX(at) AS last
    FROM events WHERE name = 'error' AND at >= ?1 GROUP BY message ORDER BY last DESC LIMIT 50`,
};

const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).join();

/** `?days=30` looks at the last 30 days; without it, at everything. */
export async function onRequestGet({ request, env }: Context): Promise<Response> {
  if (!env.DB || !env.STATS_KEY) return reply(503, { error: 'not configured' });
  // Hashes, so that the time it takes tells nothing about the key.
  if (await hash(request.headers.get('Authorization') ?? '') !== await hash(`Bearer ${env.STATS_KEY}`)) return reply(401, { error: 'key' });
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
