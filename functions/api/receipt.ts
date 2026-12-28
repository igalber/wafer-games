/* /api/receipt, run by Cloudflare Pages: signs what a player has reached who is not on the World board. The browser keeps the receipt, and sends it to api/board.ts if the player joins. Needs the secret TICKET_KEY.
   Neither reads nor writes the database, so nothing is stored about the player, and it takes no place of a daily limit. */

import { boardId, BOARDS, type BoardMode, OLD_UNTIL, possible, TICKETS_SINCE } from '../../src/world';
import { type Accepted, acceptResult, BOARD_KEY, fromGame, makeReceipt, readBody, reply } from '../shared';

interface Context { request: Request; env: { TICKET_KEY?: string } }

/** A result from before there were tickets for everyone: only `at` says when that was, 0 if it is not known. */
function acceptOld(mode: BoardMode, entry: unknown, at: unknown): Accepted | string {
  if (Date.now() >= OLD_UNTIL) return 'too late';
  if (typeof at !== 'number' || !Number.isInteger(at) || at < 0 || at >= TICKETS_SINCE) return 'not from before';
  return possible(mode, entry) ? { mode, entry, node: 0, began: at, seconds: null, unproven: true } : 'not possible';
}

/** Takes `mode` and `entry`, with the `ticket` and the `node` of the run, night or lot, or with `at` for one from before the release. */
export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!fromGame(request)) return reply(403, { error: 'origin' });
  if (!env.TICKET_KEY) return reply(503, { error: 'not configured' });
  const body = await readBody(request, 300);
  if (body instanceof Response) return body;
  const { key, entry, ticket, at, node } = body, mode = body.mode as BoardMode;
  if (typeof key !== 'string' || !BOARD_KEY.test(key) || !BOARDS.includes(mode)) return reply(400, { error: 'bad request' });
  const id = await boardId(key), accepted = ticket === undefined ? acceptOld(mode, entry, at) : await acceptResult(env.TICKET_KEY, id, { mode, entry, ticket, node });
  return typeof accepted === 'string' ? reply(400, { error: accepted }) : reply(200, { receipt: await makeReceipt(env.TICKET_KEY, id, accepted) });
}
