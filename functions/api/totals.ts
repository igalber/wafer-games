/* /api/totals, run by Cloudflare Pages: how many wafers were shattered and zombies bonked by all players, for the menu.
   Public, so it gives away nothing but these two numbers. They come from the play statistics; see diagnostics.ts. */

import { type Database, reply, run, SITE } from '../shared';

interface Context { request: Request; env: { DB?: Database } }

/** The sum is kept and brought up to date at most this often, in ms. */
const FRESH = 60_000;
/** The most that one event adds, since anyone can send events: a single forged one must not spoil the numbers. Real ones stay below it. */
const MOST = 2_000;

const sum = (keys: string[]) => `COALESCE(SUM(MIN(${MOST}, MAX(0, ${keys.map((k) => `COALESCE(CAST(json_extract(data, '$.${k}') AS INTEGER), 0)`).join(' + ')}))) FILTER (WHERE name = 'time'), 0)`;
/** Adds the events since the last time, and reads only those, as D1 charges for every row. One statement, so that two requests at once cannot add the same events twice. */
const UPDATE = `INSERT INTO totals (id, at, upto, shattered, bonked)
  SELECT 1, ?1, COALESCE(MAX(rowid), 0), ${sum(['silicon', 'explosive', 'ricochet', 'sic', 'taiko'])}, ${sum(['bonked'])}
    FROM events WHERE rowid > COALESCE((SELECT upto FROM totals), 0)
  ON CONFLICT (id) DO UPDATE SET at = excluded.at, upto = MAX(upto, excluded.upto),
    shattered = shattered + excluded.shattered, bonked = bonked + excluded.bonked
  RETURNING shattered, bonked`;

export async function onRequestGet({ request, env }: Context): Promise<Response> {
  // A browser sends no Origin with this request, so only the address itself can be checked.
  if (new URL(request.url).origin !== SITE) return reply(403, { error: 'origin' });
  const { DB } = env;
  if (!DB) return reply(503, { error: 'not configured' });
  const now = Date.now();
  try {
    const [kept] = await run(DB, [DB.prepare('SELECT shattered, bonked FROM totals WHERE at > ?').bind(now - FRESH)]);
    const [totals] = kept.results.length ? kept.results : (await run(DB, [DB.prepare(UPDATE).bind(now)]))[0].results;
    return reply(200, totals);
  } catch (e) {
    console.error('totals', e);
    return reply(502, { error: 'database' });
  }
}
