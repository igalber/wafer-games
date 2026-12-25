/* /api/moderate, run by Cloudflare Pages: for the owner's page at /stats, to hide players from the World board. Needs the secret STATS_KEY.
   GET lists those near the top and all who are hidden, and says which results look forged; POST hides one, or shows them again. */

import { doubts, stored, weekOf } from '../../src/world';
import { type Database, fromGame, isOwner, readBody, reply, run } from '../shared';

interface Context { request: Request; env: { DB?: Database; STATS_KEY?: string } }
/** A row of `LIST`. */
interface Listed { id: string; name: string; country: string; hidden: number; score: number | null; wave: number | null; lasted: number | null; metres: number | null; thrown: number | null }

const ZOMBIES = stored('defense');
const top = (mode: string, week: string) => `id IN (SELECT player FROM board WHERE mode = '${mode}' AND week = ${week} ORDER BY value DESC LIMIT 50)`;
/** Adds the best of all time in a mode. */
const best = (mode: string, as: string) => `LEFT JOIN board ${as} ON ${as}.player = id AND ${as}.mode = '${mode}' AND ${as}.week = 0`;
const LIST = `SELECT id, name, country, hidden, z.value AS score, z.wave AS wave, z.seconds AS lasted, o.value AS metres, o.seconds AS thrown
  FROM board_players ${best(ZOMBIES, 'z')} ${best('olympics', 'o')}
  WHERE hidden = 1 OR ${top(ZOMBIES, '0')} OR ${top('olympics', '0')} OR ${top(ZOMBIES, '?1')} OR ${top('olympics', '?1')}
  ORDER BY hidden DESC, score DESC, metres DESC LIMIT 400`;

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
  const [{ results }] = await run(db, [db.prepare(LIST).bind(weekOf(Date.now()))]);
  const players = (results as unknown as Listed[]).map(({ wave, lasted, thrown, ...p }) => ({ ...p, doubts: [
    ...(p.score === null ? [] : doubts('defense', [p.score, wave!], lasted).map((why) => `Zombie attack: ${why}`)),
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
  if (typeof body.id !== 'string' || !/^[0-9a-f]{32}$/.test(body.id) || typeof body.hidden !== 'boolean') return reply(400, { error: 'bad request' });
  await run(db, [db.prepare('UPDATE board_players SET hidden = ? WHERE id = ?').bind(body.hidden ? 1 : 0, body.id)]);
  return new Response(null, { status: 204 });
});
