/* /api/save, run by Cloudflare Pages: keeps the save of players who sync their devices. POST loads it, PUT stores it, DELETE erases it.
   Needs the D1 database bound as DB; the table creates itself.
   Saves arrive encrypted. The key is in the player's link and never gets here, so neither this function nor the database can read them.
   The id is made from the key, and nobody without the link can guess it. It is only accepted in the body, so that it is in no log of addresses. */

import { type Database, DAY, fromGame, reply, run, takePlace } from '../shared';

interface Context { request: Request; env: { DB?: Database } }

const ID = /^[\w-]{22}$/;
/** A full save is about 2,000. */
const DATA = /^[\w-]{40,5000}$/;
const MAX_BODY = 5_200;
/** Requests in a day, from everyone together. Each writes up to 2 rows; with the statistics that stays under the 100,000 of Cloudflare's free plan. */
const DAILY = 15_000;
/** New links in a day. So a script would need more than a year to fill the 500 MB of a free database, and by then its first ones are gone. */
const NEW = 200;
/** Days that a save is kept after it was last stored. */
const KEPT = 365;

type Body = Record<string, unknown> & { id: string };
/** What all three have in common. */
async function handle({ request, env }: Context, answer: (db: Database, body: Body) => Promise<Response>): Promise<Response> {
  if (!fromGame(request)) return reply(403, { error: 'origin' });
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
  if (typeof body.id !== 'string' || !ID.test(body.id)) return reply(400, { error: 'bad request' });
  try {
    if (!await takePlace(env.DB, 'saves', DAILY)) return reply(429, { error: 'daily limit' });
    return await answer(env.DB, body as Body);
  } catch (e) {
    console.error('save', e);
    return reply(502, { error: 'database' });
  }
}

/** The save as it is now. 410 when there is none: it was erased, or not used for too long. */
async function current(db: Database, id: string, status: number) {
  const [{ results: [save] }] = await run(db, [db.prepare('SELECT version, data FROM saves WHERE id = ?').bind(id)]);
  return save ? reply(status, save) : reply(410, { error: 'no save' });
}

export const onRequestPost = (context: Context) => handle(context, (db, { id }) => current(db, id, 200));

/** `version` is the one that the new save was made from, or 0 for a new link. 409, with the save as it is now, when another device was faster. */
export const onRequestPut = (context: Context) => handle(context, async (db, { id, version, data }) => {
  if (!Number.isSafeInteger(version) || (version as number) < 0 || typeof data !== 'string' || !DATA.test(data)) return reply(400, { error: 'bad request' });
  const today = Math.floor(Date.now() / DAY);
  if (version === 0) {
    if (!await takePlace(db, 'links', NEW)) return reply(429, { error: 'daily limit' });
    // Reads the whole table, so once a day.
    if (await takePlace(db, 'purge', 1)) await run(db, [db.prepare('DELETE FROM saves WHERE day < ?').bind(today - KEPT)]);
  }
  const [{ results: [stored] }] = await run(db, [version === 0
    ? db.prepare('INSERT INTO saves (id, version, day, data) VALUES (?, 1, ?, ?) ON CONFLICT (id) DO NOTHING RETURNING version').bind(id, today, data)
    : db.prepare('UPDATE saves SET version = version + 1, day = ?, data = ? WHERE id = ? AND version = ? RETURNING version').bind(today, data, id, version)]);
  return stored ? reply(200, stored) : current(db, id, 409);
});

export const onRequestDelete = (context: Context) => handle(context, async (db, { id }) => {
  await run(db, [db.prepare('DELETE FROM saves WHERE id = ?').bind(id)]);
  return new Response(null, { status: 204 });
});
