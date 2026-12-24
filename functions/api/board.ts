/* /api/board, run by Cloudflare Pages: the public World board. GET gives the best of this week or of all time, POST puts a player's results on it, DELETE takes all of them off.
   Needs the D1 database bound as DB; the tables create themselves. Only players who have joined the board send anything.
   The key is made on the player's device, stored only as a hash, and never given to anyone. It has nothing to do with the id of the play statistics, so the two cannot be put together. */

import { acceptCountry } from '../../src/countries';
import { nameProblem, tidyName } from '../../src/names';
import { aliasOf, boardId, BOARDS, type BoardMode, LINES, possible, weekOf } from '../../src/world';
import { DAY, type Database, fromGame, readBody, reply, run, SITE, takePlace } from '../shared';

interface Context { request: Request; env: { DB?: Database } }

const KEY = /^[\w-]{22}$/;
const MAX_BODY = 500;
/** Results accepted in a day, from everyone together. Each writes about 12 rows, with taking it off again; with the statistics and the saves that stays under the 100,000 of Cloudflare's free plan. */
const DAILY = 800;
/** Days that a player stays on the board after the last message; the game sends one a month to those who still play. */
const KEPT = 365;

const LIST = `SELECT name, country, value, wave FROM board JOIN board_players ON id = player
  WHERE mode = ? AND week = ? AND hidden = 0 ORDER BY value DESC, at LIMIT ${LINES}`;
/** `?span=all` for all time, otherwise this week. Public, so it gives no ids. */
export async function onRequestGet({ request, env }: Context): Promise<Response> {
  const url = new URL(request.url);
  // A browser sends no Origin with this request, so only the address itself can be checked.
  if (url.origin !== SITE) return reply(403, { error: 'origin' });
  const { DB } = env;
  if (!DB) return reply(503, { error: 'not configured' });
  const week = url.searchParams.get('span') === 'all' ? 0 : weekOf(Date.now());
  try {
    const lists = await run(DB, BOARDS.map((mode) => DB.prepare(LIST).bind(mode, week)));
    return reply(200, Object.fromEntries(BOARDS.map((mode, i) => [mode, lists[i].results])));
  } catch (e) {
    console.error('board', e);
    return reply(502, { error: 'database' });
  }
}

/** `ever`: the best of all time; `now`: the best of the week with the number `week`. */
export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!fromGame(request)) return reply(403, { error: 'origin' });
  const { DB } = env;
  if (!DB) return reply(503, { error: 'not configured' });
  const body = await readBody(request, MAX_BODY);
  if (body instanceof Response) return body;
  const { key, name, country, mode, week, now, ever } = body;
  const at = Date.now(), thisWeek = weekOf(at);
  if (typeof key !== 'string' || !KEY.test(key) || !BOARDS.includes(mode as BoardMode)
    || typeof name !== 'string' || name !== tidyName(name) || nameProblem(name) || country !== acceptCountry(country)) return reply(400, { error: 'bad request' });
  if (!possible(mode as BoardMode, ever) || (now !== null && !possible(mode as BoardMode, now))) return reply(400, { error: 'not possible' });
  try {
    if (!await takePlace(DB, 'board', DAILY)) return reply(429, { error: 'daily limit' });
    const id = await boardId(key), today = Math.floor(at / DAY);
    // Reads whole tables, so once a day.
    if (await takePlace(DB, 'board-purge', 1)) await run(DB, [
      DB.prepare('DELETE FROM board WHERE (week > 0 AND week < ?1) OR player IN (SELECT id FROM board_players WHERE day < ?2)').bind(thisWeek - 1, today - KEPT),
      DB.prepare('DELETE FROM board_players WHERE day < ?').bind(today - KEPT),
    ]);
    const put = (span: number, [value, wave = 0]: number[]) => DB.prepare(`INSERT INTO board (player, mode, week, value, wave, at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (player, mode, week) DO UPDATE SET value = excluded.value, wave = excluded.wave, at = excluded.at WHERE excluded.value > value`).bind(id, mode, span, value, wave, at);
    await run(DB, [
      // `hidden` stays as the owner has set it.
      DB.prepare(`INSERT INTO board_players (id, name, country, hidden, day) VALUES (?, ?, ?, 0, ?)
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, country = excluded.country, day = excluded.day`).bind(id, name || aliasOf(id), country, today),
      put(0, ever),
      ...(now && week === thisWeek ? [put(thisWeek, now)] : []), // The week may have ended on the way.
    ]);
  } catch (e) {
    console.error('board', e);
    return reply(502, { error: 'database' });
  }
  return new Response(null, { status: 204 });
}

/** Has no daily limit, so that leaving always works. It writes nothing for an unknown key, and what it erases was counted when it was sent. */
export async function onRequestDelete({ request, env }: Context): Promise<Response> {
  if (!fromGame(request)) return reply(403, { error: 'origin' });
  const { DB } = env;
  if (!DB) return reply(503, { error: 'not configured' });
  const body = await readBody(request, MAX_BODY);
  if (body instanceof Response) return body;
  if (typeof body.key !== 'string' || !KEY.test(body.key)) return reply(400, { error: 'bad request' });
  try {
    const id = await boardId(body.key);
    await run(DB, [DB.prepare('DELETE FROM board WHERE player = ?').bind(id), DB.prepare('DELETE FROM board_players WHERE id = ?').bind(id)]);
  } catch (e) {
    console.error('board', e);
    return reply(502, { error: 'database' });
  }
  return new Response(null, { status: 204 });
}
