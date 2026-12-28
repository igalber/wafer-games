/* /api/ticket, run by Cloudflare Pages: the game asks for a ticket when a run, a night or a lot begins, and sends it along with the result: to api/board.ts for a player of the World board, and for all others to api/receipt.ts.
   It says when that was, by the clock of the server. Needs the secret TICKET_KEY.
   Neither reads nor writes the database, so it takes no place of a daily limit. */

import { boardId, BOARDS, type BoardMode } from '../../src/world';
import { BOARD_KEY, fromGame, makeTicket, readBody, reply } from '../shared';

interface Context { request: Request; env: { TICKET_KEY?: string } }

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  const at = Date.now();
  if (!fromGame(request)) return reply(403, { error: 'origin' });
  if (!env.TICKET_KEY) return reply(503, { error: 'not configured' });
  const body = await readBody(request, 100);
  if (body instanceof Response) return body;
  const { key, mode } = body;
  if (typeof key !== 'string' || !BOARD_KEY.test(key) || !BOARDS.includes(mode as BoardMode)) return reply(400, { error: 'bad request' });
  return reply(200, { ticket: await makeTicket(env.TICKET_KEY, mode as BoardMode, await boardId(key), at) });
}
