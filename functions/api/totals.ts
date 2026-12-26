/* /api/totals, run by Cloudflare Pages: how many wafers were shattered and zombies bonked by all players, for the menu.
   Public, so it gives away nothing but these two numbers. They come from the play statistics; see diagnostics.ts. */

import { type Database, reply, run, SITE } from '../shared';
import { addUp } from '../upkeep';

interface Context { request: Request; env: { DB?: Database } }

/** The sum is kept and brought up to date at most this often, in ms. */
const FRESH = 60_000;
const TOTALS = 'SELECT shattered, bonked FROM totals';

export async function onRequestGet({ request, env }: Context): Promise<Response> {
  // A browser sends no Origin with this request, so only the address itself can be checked.
  if (new URL(request.url).origin !== SITE) return reply(403, { error: 'origin' });
  const { DB } = env;
  if (!DB) return reply(503, { error: 'not configured' });
  const now = Date.now();
  try {
    const [kept] = await run(DB, [DB.prepare(`${TOTALS} WHERE at > ?`).bind(now - FRESH)]);
    const [totals] = kept.results.length ? kept.results : (await run(DB, [addUp(DB, now), DB.prepare(TOTALS)]))[1].results;
    return reply(200, totals);
  } catch (e) {
    console.error('totals', e);
    return reply(502, { error: 'database' });
  }
}
