/* POST /api/report, run by Cloudflare Pages: opens a GitHub issue from a player's report.
   Players need no GitHub account: the issue is opened with our token, which stays here, in the secret GITHUB_TOKEN.
   The repository is public, so anyone can read what a player sends. */

const ISSUES = 'https://api.github.com/repos/igalber/wafer-games/issues';
const LABEL = 'player-report';
/** Reports accepted in 24 hours, from everyone together. Anyone can call this address, so a script must not be able to flood the repository. */
const DAILY = 30;
const MAX_BODY = 12_000;

interface Context { request: Request; env: { GITHUB_TOKEN?: string } }

const reply = (status: number, body: object) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Player text goes in a code block, so that it cannot mention people, link or load pictures. */
function block(s: string) {
  const longest = Math.max(2, ...(s.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}text\n${s}\n${fence}`;
}

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply(403, { error: 'origin' });
  if (!env.GITHUB_TOKEN) return reply(503, { error: 'not configured' });

  if (Number(request.headers.get('Content-Length')) > MAX_BODY) return reply(413, { error: 'too long' });
  let data: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return reply(413, { error: 'too long' });
    data = Object(JSON.parse(raw));
  } catch {
    return reply(400, { error: 'bad request' });
  }
  const title = text(data.title, 100).replace(/\s+/g, ' ');
  const description = text(data.description, 3000);
  const details = text(data.details, 1500);
  const idea = data.kind === 'idea';
  if (!title) return reply(400, { error: 'no title' });

  const github = (url: string, init: RequestInit = {}) => fetch(url, {
    ...init,
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'wafer-games',
      'Content-Type': 'application/json',
    },
  });
  try {
    // The newest reports; when the last of them is under a day old, the day is full.
    const recent = await github(`${ISSUES}?labels=${LABEL}&state=all&sort=created&direction=desc&per_page=${DAILY}`);
    if (!recent.ok) throw new Error(`list ${recent.status}`);
    const issues = await recent.json() as { created_at: string }[];
    if (issues.length >= DAILY && Date.now() - Date.parse(issues[DAILY - 1].created_at) < 86_400_000) return reply(429, { error: 'daily limit' });

    const body = [description && block(description), details && `**Sent by the game**\n${block(details)}`, '_Reported by a player with the Open TFS button._'];
    const created = await github(ISSUES, {
      method: 'POST',
      body: JSON.stringify({ title, body: body.filter(Boolean).join('\n\n'), labels: [LABEL, idea ? 'enhancement' : 'bug'] }),
    });
    if (!created.ok) throw new Error(`create ${created.status}`);
    return reply(201, { number: (await created.json() as { number: number }).number });
  } catch (e) {
    console.error('report failed:', e); // Shown in the Cloudflare log of the function.
    return reply(502, { error: 'github' });
  }
}
