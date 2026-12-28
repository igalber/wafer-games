/* /api/diagnostics, run by Cloudflare Pages. POST stores one event of a game; GET sums them all up for stats.html; DELETE erases all of a player.
   Needs a D1 database bound as DB, and for reading the secret STATS_KEY. The tables create themselves. How much is stored and for how long is in upkeep.ts, the questions of the page in sums.ts.
   Neither the IP address nor the browser's name is stored. Anyone can call this address, so the numbers can be forged. */

import { LAST_WAVE, NODE_NAMES } from '../../src/insights';
import { RELEASE } from '../../src/world';
import { type Database, DAY, fromGame, isOwner, readBody, reply, run, takePlace } from '../shared';
import { MODES, sumUp } from '../sums';
import { DAILY, erase, FULL, hasRoom, NEW, NEXT, stored } from '../upkeep';

interface Context { request: Request & { cf?: { country?: string } }; env: { DB?: Database; STATS_KEY?: string }; waitUntil?: (work: Promise<unknown>) => void }

const NAMES = ['visit', 'play', 'time', 'run', 'night', 'lot', 'share', 'error'];
/** A real event is under 3,000. */
const MAX_BODY = 4_000;
/** Bytes that the data of an event may take. Real ones have about 200; the text of an error, with a message of 200 characters and a stack of 300, up to 1,600. */
const DATA = 400, ERROR = 1_600;
/** The same for each of the two lists of a player, which are about 800 with everything unlocked. */
const LIST = 1_500;
/** Rows that the statistics page may read in a day before it gets answers that were given before. The database may read 5 million, for the whole site. */
const READS = 1_200_000;
const PLAYER = /^[0-9a-f-]{36}$/;
/** Far above anything the game sends, and far below where a sum of them would overflow, which makes SQLite refuse the whole question. */
const MOST = 1e9;

const number = (v: unknown) => (typeof v === 'number' ? Math.min(Math.max(v, -MOST), MOST) : 0);
/** Those of the values that fit into so many bytes of JSON. */
function fitting<T>(values: T[], bytes: number) {
  let left = bytes;
  return values.filter((v) => {
    const size = new TextEncoder().encode(JSON.stringify(v)).length + 1, fits = size <= left;
    if (fits) left -= size;
    return fits;
  });
}
/** Ids of achievements or upgrades, as JSON. */
const ids = (v: unknown) => JSON.stringify(fitting([...new Set(Array.isArray(v) ? v : [])].filter((s) => typeof s === 'string' && /^[a-z0-9-]{1,24}$/.test(s)).slice(0, 100), LIST));
/** The only data that is text. */
const TEXTS = ['way', 'message', 'stack'];
/** Numbers that must be whole, and no higher than this. */
const HIGHEST: Record<string, number> = { wave: LAST_WAVE, node: NODE_NAMES.length - 1 };
const whole = (k: string, x: unknown) => !Object.hasOwn(HIGHEST, k) || (Number.isInteger(x) && (x as number) >= 0 && (x as number) <= HIGHEST[k]);
/** Only numbers and known texts, so that nothing unexpected gets into the sums. */
const plain = (v: unknown, bytes: number) => JSON.stringify(Object.fromEntries(fitting(Object.entries(Object(v)).slice(0, 20)
  .filter(([k, x]) => typeof x === (TEXTS.includes(k) ? 'string' : 'number') && whole(k, x))
  .map(([k, x]) => [k.slice(0, 24), typeof x === 'string' ? x.slice(0, 300) : number(x)]), bytes)));

export async function onRequestPost(context: Context): Promise<Response> {
  const { request, env } = context;
  if (!fromGame(request)) return reply(403, { error: 'origin' });
  const { DB } = env;
  if (!DB) return reply(503, { error: 'not configured' });
  const body = await readBody(request, MAX_BODY);
  if (body instanceof Response) return body;
  const { player, name, mode } = body;
  if (typeof player !== 'string' || !PLAYER.test(player) || !NAMES.includes(name as string)) return reply(400, { error: 'bad request' });

  const now = Date.now();
  // Missing when the game could not start; what is known from before then stays.
  const state = body.state ? Object(body.state) as Record<string, unknown> : null;
  const release = state?.release === RELEASE ? RELEASE : 0;
  const store = async () => {
    if (!await hasRoom(DB, now)) return reply(429, { error: 'full' });
    const [{ results: [known] }] = await run(DB, [DB.prepare('SELECT upgrades, release FROM players WHERE id = ?').bind(player)]);
    if ((!known && !await takePlace(DB, 'players', NEW)) || !await takePlace(DB, 'events', DAILY)) return reply(429, { error: 'daily limit' });
    // The page counts who has ever unlocked each upgrade, and they are gone after a move to another node. So within a release they add up.
    const before: string[] = release && known?.release === release ? JSON.parse(known.upgrades as string ?? '[]') : [];
    await run(DB, [
      DB.prepare(`INSERT INTO players (id, first, last, country, touch, badges, upgrades, score, metres, streak, release) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET last = excluded.last, country = excluded.country, touch = excluded.touch,
          badges = COALESCE(excluded.badges, badges), upgrades = COALESCE(excluded.upgrades, upgrades),
          score = COALESCE(excluded.score, score), metres = COALESCE(excluded.metres, metres), streak = COALESCE(excluded.streak, streak), release = MAX(release, excluded.release)`)
        .bind(player, now, now, request.cf?.country ?? '', body.touch ? 1 : 0,
          state && ids(state.badges), state && ids([...(Array.isArray(state.upgrades) ? state.upgrades : []), ...before]), state && number(state.score), state && number(state.metres), state && number(state.streak), release),
      DB.prepare(`INSERT INTO events (rowid, at, player, name, mode, data) VALUES (${NEXT}, ?, ?, ?, ?, ?)`)
        .bind(now, player, name, MODES.includes(mode as string) ? mode : '', plain(release ? { release, ...Object(body.data) } : body.data, name === 'error' ? ERROR : DATA)),
    ]);
    return new Response(null, { status: 204 });
  };
  try {
    const work = store();
    context.waitUntil?.(work.catch(() => {})); // The page may be closed already, but the upkeep of the day should not stop halfway. Not taken out of the context, as it may not work without it.
    return await work;
  } catch (e) {
    console.error('diagnostics', e);
    return reply(502, { error: 'database' });
  }
}

/** The id is random and known only to the player's browser, so whoever has it may erase what was sent with it. No limit can refuse it; see `erase`. */
export async function onRequestDelete({ request, env }: Context): Promise<Response> {
  if (!fromGame(request)) return reply(403, { error: 'origin' });
  const { DB } = env;
  if (!DB) return reply(503, { error: 'not configured' });
  const body = await readBody(request, 200);
  if (body instanceof Response) return body;
  const { player } = body;
  if (typeof player !== 'string' || !PLAYER.test(player)) return reply(400, { error: 'bad request' });
  try {
    await erase(DB, player, Date.now());
  } catch (e) {
    console.error('diagnostics', e);
    return reply(502, { error: 'database' });
  }
  return new Response(null, { status: 204 });
}

/** `?days=30` looks at today and the 29 days before it (in UTC), so that only the last day is not whole; without it, at everything.
    `storage` tells how much of the room is taken. After READS the last answer for the same period is given again, with `kept`; `before.now` tells when that was. */
export async function onRequestGet({ request, env }: Context): Promise<Response> {
  if (!env.DB || !env.STATS_KEY) return reply(503, { error: 'not configured' });
  if (!await isOwner(request, env.STATS_KEY)) return reply(401, { error: 'key' });
  const { DB } = env, now = Date.now(), today = Math.floor(now / DAY), asked = Number(new URL(request.url).searchParams.get('days'));
  const days = asked > 0 ? Math.min(Math.ceil(asked), today + 1) : 0, since = days ? (today - days + 1) * DAY : 0;
  try {
    const { stored: taken } = await stored(DB), room = { stored: taken, most: FULL };
    const [spent] = await run(DB, [DB.prepare("SELECT 1 FROM limits WHERE name = 'read' AND day = ? AND n >= ?").bind(today, READS)]);
    if (spent.results.length) {
      const [{ results: [last] }] = await run(DB, [DB.prepare('SELECT answer FROM answers WHERE days = ?').bind(days)]);
      return last ? reply(200, { ...JSON.parse(last.answer as string), storage: [{ ...room, kept: 1 }] }) : reply(429, { error: 'daily limit' });
    }
    const { read, stats } = await sumUp(DB, since, now);
    if (read) await takePlace(DB, 'read', Number.MAX_SAFE_INTEGER, read);
    await run(DB, [DB.prepare('INSERT INTO answers (days, answer) VALUES (?, ?) ON CONFLICT (days) DO UPDATE SET answer = excluded.answer').bind(days, JSON.stringify(stats))]);
    return reply(200, { ...stats, storage: [room] });
  } catch (e) {
    console.error('diagnostics', e);
    return reply(502, { error: 'database' });
  }
}
