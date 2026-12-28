/* /api/board, run by Cloudflare Pages: the public World board. GET gives the best of this week or of all time, POST puts a player's results on it, DELETE takes all of them off, or moves them to another key of the same player.
   Needs the D1 database bound as DB, whose tables create themselves, and the secret TICKET_KEY. Only players who have joined the board send anything here.
   The key is made on the player's device, stored only as a hash, and never given to anyone. It has nothing to do with the id of the play statistics, so the two cannot be put together. */

import { acceptCountry } from '../../src/countries';
import { nameProblem, tidyName } from '../../src/names';
import { aliasOf, boardId, BOARDS, type BoardMode, LINES, RELEASE, stored, weekOf } from '../../src/world';
import { type Accepted, acceptResult, BOARD_KEY, DAY, type Database, fromGame, readBody, readReceipt, reply, run, SITE, takePlace } from '../shared';

interface Context { request: Request; env: { DB?: Database; TICKET_KEY?: string } }

const MAX_BODY = 500;
/** Results accepted in a day, from everyone together. Each writes about 12 rows, with taking it off again; with the moves, the statistics and the saves that stays under the 100,000 of Cloudflare's free plan. */
const DAILY = 700;
/** Moves in a day, from everyone together. Each writes up to about 50 rows. */
const MOVES = 30;
/** Days that a player stays on the board after the last message; the game sends one a month to those who still play. */
const KEPT = 365;

/** In the Night Shift `wave` is the number of zombies, which decides between two of the same length. */
const list = (mode: BoardMode) => `SELECT name, country, value, wave, early, node FROM board JOIN board_players ON id = player
  WHERE mode = ? AND week = ? AND hidden = 0 AND invalid <> value ORDER BY value DESC, ${mode === 'night' ? 'wave DESC, ' : ''}at LIMIT ${LINES}`;
/** `?span=all` for all time, otherwise this week. Public, so it gives no ids. */
export async function onRequestGet({ request, env }: Context): Promise<Response> {
  const url = new URL(request.url);
  // A browser sends no Origin with this request, so only the address itself can be checked.
  if (url.origin !== SITE) return reply(403, { error: 'origin' });
  const { DB } = env;
  if (!DB) return reply(503, { error: 'not configured' });
  const week = url.searchParams.get('span') === 'all' ? 0 : weekOf(Date.now());
  try {
    const lists = await run(DB, BOARDS.map((mode) => DB.prepare(list(mode)).bind(stored(mode), week)));
    return reply(200, Object.fromEntries(BOARDS.map((mode, i) => [mode, lists[i].results])));
  } catch (e) {
    console.error('board', e);
    return reply(502, { error: 'database' });
  }
}

const COLUMNS = 'player, mode, week, value, wave, at, seconds, node, unproven, invalid';
/** The better one of two results stays, as `beats` in world.ts says; of two that are the same, the one with a ticket. The node goes along with the result, but does not count.
    What the owner has struck out never comes back, and only a result with a ticket takes its place, whatever it is worth. `invalid` stays as it is. */
const BETTER = `ON CONFLICT (player, mode, week) DO UPDATE SET value = excluded.value, wave = excluded.wave, at = excluded.at, seconds = excluded.seconds, node = excluded.node, unproven = excluded.unproven
  WHERE excluded.value NOT IN (invalid, excluded.invalid) AND (invalid = 0 OR excluded.unproven = 0) AND (invalid = value OR excluded.value > value
    OR (excluded.value = value AND ((mode = 'night' AND excluded.wave > wave) OR (excluded.wave = wave AND excluded.unproven < unproven))))`;
/** Takes a name, a flag and `early`, which only goes up (see `Row`), and with `result` also what a player has reached: `mode`, `entry` and `node` with the `ticket` from api/ticket.ts of the run or lot, or only a `receipt` from api/receipt.ts. */
export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!fromGame(request)) return reply(403, { error: 'origin' });
  const { DB, TICKET_KEY } = env;
  if (!DB) return reply(503, { error: 'not configured' });
  const body = await readBody(request, MAX_BODY);
  if (body instanceof Response) return body;
  const { key, name, country, early = 0 } = body, result = body.result === null ? null : Object(body.result) as Record<string, unknown>;
  const at = Date.now(), thisWeek = weekOf(at), withTicket = !!result && result.receipt === undefined;
  if (typeof key !== 'string' || !BOARD_KEY.test(key) || (withTicket && (!BOARDS.includes(result.mode as BoardMode) || (result.mode !== 'olympics' && result.release !== RELEASE)))
    || typeof name !== 'string' || name !== tidyName(name) || nameProblem(name) || country !== acceptCountry(country) || ![0, 1, 2].includes(early as number)) return reply(400, { error: 'bad request' });
  const id = await boardId(key), shown = name || aliasOf(id), today = Math.floor(at / DAY);
  let accepted: Accepted | null = null;
  if (result) {
    if (!TICKET_KEY) return reply(503, { error: 'not configured' });
    const answer = withTicket ? await acceptResult(TICKET_KEY, id, result as { mode: BoardMode; entry: unknown; ticket: unknown; node?: unknown }) : await readReceipt(TICKET_KEY, id, result.receipt) ?? 'receipt';
    if (typeof answer === 'string') return reply(400, { error: answer });
    accepted = answer;
  }
  try {
    if (!await takePlace(DB, 'board', DAILY)) return reply(429, { error: 'daily limit' });
    // Reads whole tables, so once a day.
    if (await takePlace(DB, 'board-purge', 1)) await run(DB, [
      DB.prepare('DELETE FROM board WHERE (week > 0 AND week < ?1) OR player IN (SELECT id FROM board_players WHERE day < ?2)').bind(thisWeek - 1, today - KEPT),
      DB.prepare('DELETE FROM board_players WHERE day < ?').bind(today - KEPT),
    ]);
    if (!accepted) {
      // Only for those who are there already: without a result there is nothing to show.
      await run(DB, [DB.prepare('UPDATE board_players SET name = ?, country = ?, day = ?, early = MAX(early, ?) WHERE id = ?').bind(shown, country, today, early, id)]);
      return new Response(null, { status: 204 });
    }
    const { mode, entry: [value, wave = 0], node, began, seconds, unproven } = accepted;
    const put = (span: number) => DB.prepare(`INSERT INTO board (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
      ${BETTER}`).bind(id, stored(mode), span, value, wave, at, seconds, node, unproven ? 1 : 0);
    await run(DB, [
      // `hidden` stays as the owner has set it.
      DB.prepare(`INSERT INTO board_players (id, name, country, hidden, day, early) VALUES (?, ?, ?, 0, ?, ?)
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, country = excluded.country, day = excluded.day, early = MAX(early, excluded.early)`).bind(id, shown, country, today, early),
      put(0), ...(weekOf(began) === thisWeek ? [put(thisWeek)] : []),
    ]);
  } catch (e) {
    console.error('board', e);
    return reply(502, { error: 'database' });
  }
  return new Response(null, { status: 204 });
}

/** Moves what `from` has to `into`, where the better one of two results stays. Whoever is hidden stays hidden, and what was struck out in one place stays out in both. */
const move = (db: Database, from: string, into: string) => [
  db.prepare(`INSERT INTO board_players (id, name, country, hidden, day, early) SELECT ?2, name, country, hidden, day, early FROM board_players WHERE id = ?1
    ON CONFLICT (id) DO UPDATE SET hidden = MAX(hidden, excluded.hidden), day = MAX(day, excluded.day), early = MAX(early, excluded.early)`).bind(from, into),
  db.prepare(`UPDATE board SET invalid = other.invalid FROM (SELECT mode, week, invalid FROM board WHERE player = ?1 AND invalid <> 0) AS other
    WHERE board.player = ?2 AND board.mode = other.mode AND board.week = other.week AND board.invalid = 0`).bind(from, into),
  db.prepare(`INSERT INTO board (${COLUMNS}) SELECT ?2, mode, week, value, wave, at, seconds, node, unproven, invalid FROM board WHERE player = ?1
    ${BETTER}`).bind(from, into),
];
/** Takes a player off the board. With `into`, another key, the results go there first: two devices that were on the board have been linked.
    Leaving has no daily limit, so that it always works. It writes nothing for an unknown key, and what it erases was counted when it was sent. */
export async function onRequestDelete({ request, env }: Context): Promise<Response> {
  if (!fromGame(request)) return reply(403, { error: 'origin' });
  const { DB } = env;
  if (!DB) return reply(503, { error: 'not configured' });
  const body = await readBody(request, MAX_BODY);
  if (body instanceof Response) return body;
  const { key, into } = body;
  if (typeof key !== 'string' || !BOARD_KEY.test(key) || (into !== undefined && (typeof into !== 'string' || !BOARD_KEY.test(into) || into === key))) return reply(400, { error: 'bad request' });
  try {
    const id = await boardId(key), moves: ReturnType<typeof move> = [];
    if (into !== undefined) {
      const [known] = await run(DB, [DB.prepare('SELECT id FROM board_players WHERE id = ?').bind(id)]);
      if (!known.results.length) return new Response(null, { status: 204 });
      if (!await takePlace(DB, 'board-move', MOVES)) return reply(429, { error: 'daily limit' });
      moves.push(...move(DB, id, await boardId(into)));
    }
    await run(DB, [...moves, DB.prepare('DELETE FROM board WHERE player = ?').bind(id), DB.prepare('DELETE FROM board_players WHERE id = ?').bind(id)]);
  } catch (e) {
    console.error('board', e);
    return reply(502, { error: 'database' });
  }
  return new Response(null, { status: 204 });
}
