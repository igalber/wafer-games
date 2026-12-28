/* /api/moderate, run by Cloudflare Pages: for the owner's page at /stats, to hide players from the World board, or a single result. Needs the secret STATS_KEY.
   GET lists those near the top, all who are hidden, and all with a result that is from before the tickets or struck out, and says which results look forged; POST hides a player or strikes out a result, or takes that back. */

import { BOARDS, type BoardMode, doubts, stored, weekOf } from '../../src/world';
import { type Database, fromGame, isOwner, readBody, reply, run } from '../shared';

interface Context { request: Request; env: { DB?: Database; STATS_KEY?: string } }
/** A row of `LIST`. */
interface Listed { id: string; name: string; country: string; hidden: number; score: number | null; wave: number | null; lasted: number | null; node: number | null; nights: number | null; bonked: number | null; nightNode: number | null; metres: number | null; thrown: number | null }
/** A result of this week or of all time (`ever`), or both. */
interface Result { player: string; mode: string; value: number; wave: number; node: number; ever: number; week: number; unproven: number; invalid: number }

const ZOMBIES = stored('defense'), NIGHT = stored('night');
const top = (mode: string, week: string) => `id IN (SELECT player FROM board WHERE mode = '${mode}' AND week = ${week} ORDER BY value DESC LIMIT 50)`;
/** Adds the best of all time in a mode. */
const best = (mode: string, as: string) => `LEFT JOIN board ${as} ON ${as}.player = id AND ${as}.mode = '${mode}' AND ${as}.week = 0`;
const LIST = `SELECT id, name, country, hidden, z.value AS score, z.wave AS wave, z.seconds AS lasted, z.node AS node, n.value AS nights, n.wave AS bonked, n.node AS nightNode, o.value AS metres, o.seconds AS thrown
  FROM board_players ${best(ZOMBIES, 'z')} ${best(NIGHT, 'n')} ${best('olympics', 'o')}
  WHERE hidden = 1 OR id IN (SELECT player FROM board WHERE unproven = 1 OR invalid = value) OR ${[ZOMBIES, NIGHT, 'olympics'].flatMap((mode) => [top(mode, '0'), top(mode, '?1')]).join(' OR ')}
  ORDER BY hidden DESC, score DESC, nights DESC, metres DESC LIMIT 400`;
/** Every result that the board has of these players, whether it is shown or not. The one of all time and the one of this week are often the same. */
const RESULTS = `SELECT player, mode, value, wave, node, MAX(week = 0) AS ever, MAX(week = ?1) AS week, MAX(unproven) AS unproven, MAX(invalid = value) AS invalid
  FROM board WHERE week IN (0, ?1) AND player IN (SELECT id FROM (${LIST})) GROUP BY player, mode, value, wave, node ORDER BY ever DESC`;

async function handle({ request, env }: Context, answer: (db: Database) => Promise<Response>) {
  if (!env.DB || !env.STATS_KEY) return reply(503, { error: 'not configured' });
  if (!await isOwner(request, env.STATS_KEY)) return reply(401, { error: 'key' });
  try {
    return await answer(env.DB);
  } catch (e) {
    console.error('moderate', e);
    return reply(502, { error: 'database' });
  }
}
export const onRequestGet = (context: Context) => handle(context, async (db) => {
  const week = weekOf(Date.now()), [{ results }, all] = await run(db, [db.prepare(LIST).bind(week), db.prepare(RESULTS).bind(week)]);
  const reached = new Map<string, object[]>();
  for (const { player, mode, ...result } of all.results as unknown as Result[]) {
    const known = BOARDS.find((m) => stored(m) === mode); // Not those of the first release.
    if (known) reached.set(player, [...reached.get(player) ?? [], { mode: known, ...result }]);
  }
  const players = (results as unknown as Listed[]).map(({ wave, lasted, node, bonked, nightNode, thrown, ...p }) => ({ ...p, results: reached.get(p.id) ?? [], doubts: [
    ...(p.score === null ? [] : doubts('defense', [p.score, wave!], lasted, node!).map((why) => `Zombie attack: ${why}`)),
    ...(p.nights === null ? [] : doubts('night', [p.nights, bonked!], null, nightNode!).map((why) => `Night Shift: ${why}`)),
    ...(p.metres === null ? [] : doubts('olympics', [p.metres], thrown).map((why) => `Olympics: ${why}`)),
  ] }));
  // Those to be looked at come first; otherwise the order stays.
  const later = (p: (typeof players)[number]) => Number(!p.doubts.length || !!p.hidden);
  return reply(200, { players: players.sort((a, b) => later(a) - later(b)) });
});
export const onRequestPost = (context: Context) => handle(context, async (db) => {
  if (!fromGame(context.request)) return reply(403, { error: 'origin' });
  const body = await readBody(context.request, 200);
  if (body instanceof Response) return body;
  const { id, hidden, invalid, mode, value, wave } = body;
  if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) return reply(400, { error: 'bad request' });
  if (typeof hidden === 'boolean') {
    await run(db, [db.prepare('UPDATE board_players SET hidden = ? WHERE id = ?').bind(hidden ? 1 : 0, id)]);
    return new Response(null, { status: 204 });
  }
  if (typeof invalid !== 'boolean' || !BOARDS.includes(mode as BoardMode) || !Number.isFinite(value) || !Number.isFinite(wave)) return reply(400, { error: 'bad request' });
  // Named by what it is, so that a better one that has come in meanwhile is left alone. It may be there twice, for the week and for all time.
  const [{ results }] = await run(db, [db.prepare('UPDATE board SET invalid = ? WHERE player = ? AND mode = ? AND value = ? AND wave = ? RETURNING week').bind(invalid ? value : 0, id, stored(mode as BoardMode), value, wave)]);
  return results.length ? new Response(null, { status: 204 }) : reply(404, { error: 'gone' });
});
