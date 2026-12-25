/* Play statistics for the owner, sent to functions/api/diagnostics.ts and shown by stats.html.
   Anonymous: a random id per browser, and no text the player typed. Imported by boot.ts, so keep it free of imports. */

const ID = 'wafer-games.player';
/** Set by stats.html: whoever can read the statistics is the owner, and does not count. */
export const STATS_KEY = 'wafer-games.stats-key';

function read(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
const site = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
/** Whether this is the real site: development, tests and preview deployments do not count. */
export const real = !!site && location.origin === new URL(site.content).origin;
/** Respects Global Privacy Control. */
const on = real && !(navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl && !read(STATS_KEY);

let player = '';
/** Once the player has asked to erase everything, nothing more is sent from this page. */
let stopped = false;
function identify() {
  player ||= read(ID) ?? '';
  if (player) return;
  player = crypto.randomUUID();
  try { localStorage.setItem(ID, player); } catch { /* storage may be blocked: a new player on every visit */ }
}

/** `release`: that of Zombie attack; see world.ts. */
type State = { release: number; badges: string[]; upgrades: string[]; score: number; metres: number; streak: number };
let state: (() => State) | null = null;
/** Tells how to find out what the player has reached. It goes with every event, so a lost one does no harm. */
export function describe(how: () => State) { state = how; }

type Name = 'visit' | 'play' | 'time' | 'run' | 'lot' | 'share' | 'error';
export type ModeName = 'defense' | 'olympics' | 'practice';
export function track(name: Name, data: Record<string, string | number> = {}, mode?: ModeName) {
  if (!on || stopped) return;
  identify();
  const body = JSON.stringify({ player, name, mode, data, touch: matchMedia('(pointer: coarse)').matches, state: state?.() });
  // keepalive: also gets through while the page is being closed. The game goes on whether it arrives or not.
  fetch('api/diagnostics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
}

/** Erases on the server what this browser has sent; returns whether that worked. */
export async function eraseStats() {
  const id = player || read(ID);
  if (!id) return true;
  stopped = true;
  try {
    const answer = await fetch('api/diagnostics', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ player: id }), signal: AbortSignal.timeout(20_000) });
    stopped = answer.ok;
  } catch { stopped = false; }
  return stopped;
}
/** Everything that the game has saved in this browser, but the owner's key, without which the owner would count as a player. */
export function forgetAll() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith('wafer-games.') && key !== STATS_KEY) localStorage.removeItem(key);
  } catch { /* storage may be blocked: then nothing was saved */ }
}

/* ---------- Time played ---------- */
let seconds = 0, frames = 0;
let counts: Record<string, number> = {};
/** The same since the page was opened, whether reported or not. */
export const played: Record<string, number> = {};
/** Adds up how often something happened, for the next report of the time played. */
export function count(what: string) {
  counts[what] = (counts[what] ?? 0) + 1;
  played[what] = (played[what] ?? 0) + 1;
}
/** Called for every frame that is played, with the real seconds since the one before. */
export function clock(gap: number) {
  if (gap <= 0 || gap > 1) return; // The page was hidden.
  seconds += gap;
  frames++;
}
/** Sends what has been played since the last time. */
export function reportTime(mode: ModeName) {
  if (seconds < 1) return;
  track('time', { seconds: Math.round(seconds), fps: Math.round(frames / seconds), ...counts }, mode);
  seconds = frames = 0;
  counts = {};
}

/* ---------- Errors ---------- */
const seen = new Set<string>();
/** Each one once, and only a few, because one in the render loop would come back 60 times a second. */
export function trackError(e: unknown) {
  const message = String(e).slice(0, 200);
  if (seen.has(message) || seen.size >= 5) return;
  seen.add(message);
  track('error', { message, stack: (e instanceof Error && e.stack || '').slice(0, 300) });
}
addEventListener('error', (e) => trackError(e.error ?? e.message));
addEventListener('unhandledrejection', (e) => trackError(e.reason));
