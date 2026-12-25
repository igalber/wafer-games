/* /api/moderate, run by Cloudflare Pages: for the owner's page at /stats, to hide players from the World board. Needs the secret STATS_KEY.
   GET lists those near the top and all who are hidden; POST hides one, or shows them again. */

import { stored, weekOf } from '../../src/world';
import { type Database, fromGame, isOwner, readBody, reply, run } from '../shared';

interface Context { request: Request; env: { DB?: Database; STATS_KEY?: string } }

const ZOMBIES = stored('defense');
const top = (mode: string, week: string) => `id IN (SELECT player FROM board WHERE mode = '${mode}' AND week = ${week} ORDER BY value DESC LIMIT 50)`;
const best = (mode: string) => `(SELECT value FROM board WHERE player = id AND mode = '${mode}' AND week = 0)`;
const LIST = `SELECT id, name, country, hidden, ${best(ZOMBIES)} AS score, ${best('olympics')} AS metres FROM board_players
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
  return reply(200, { players: results });
});
export const onRequestPost = (context: Context) => handle(context, async (db) => {
  if (!fromGame(context.request)) return reply(403, { error: 'origin' });
  const body = await readBody(context.request, 200);
  if (body instanceof Response) return body;
  if (typeof body.id !== 'string' || !/^[0-9a-f]{32}$/.test(body.id) || typeof body.hidden !== 'boolean') return reply(400, { error: 'bad request' });
  await run(db, [db.prepare('UPDATE board_players SET hidden = ? WHERE id = ?').bind(body.hidden ? 1 : 0, body.id)]);
  return new Response(null, { status: 204 });
});
