/* Play statistics for the owner, sent to functions/api/diagnostics.ts and shown by stats.html.
   A random id per browser, which stays the same between visits, and no text the player typed. The player can turn them off in the options.
   Imported by boot.ts, so keep it free of imports. Its names are those of the list in storage.ts, which a test compares. */

const ID = 'wafer-games.player';
/** There while the player has the statistics turned off. Only for this browser, as the id is too: from a synced device they could come on again unasked. */
const OFF = 'wafer-games.no-stats';
/** Set by stats.html: whoever can read the statistics is the owner, and does not count. */
export const STATS_KEY = 'wafer-games.stats-key';

function read(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
const site = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
/** Whether this is the real site: development, tests and preview deployments do not count. */
export const real = !!site && location.origin === new URL(site.content).origin;
/** Why this browser never sends any, whatever the player chooses; empty if the choice counts. */
const barred = (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl ? 'your browser sends Global Privacy Control' : read(STATS_KEY) ? 'this browser has the key of the statistics' : '';
/** Turned off, but that could not be saved. */
let unsaved = false;
/** Reads the choice each time, as it may have been made in another tab. */
const chosen = () => !barred && !unsaved && !read(OFF);

/** For the options. `why` is empty when there is nothing special to tell. */
export const statsChoice = () => ({ on: chosen(), fixed: !!barred, why: barred ? `Off, because ${barred}.` : unsaved ? 'Off until this page is closed, because the browser saves nothing.' : '' });
/** The id stays, so that what was sent before can still be erased. */
export function chooseStats(on: boolean) {
  dropTime();
  unsaved = false;
  try {
    if (on) localStorage.removeItem(OFF);
    else localStorage.setItem(OFF, 'yes');
  } catch { unsaved = !on; }
}
addEventListener('storage', (e) => { if (e.key === OFF) dropTime(); });

let player = '';
/** Whether it has been saved. If there is none or another one then, all data was deleted in another tab. */
let saved = false;
/** Once the player has asked to erase everything, nothing more is sent from this page. */
let stopped = false;
const sending = () => real && !stopped && chosen();
/** Returns whether something may be sent with it. */
function identify() {
  const id = read(ID);
  if (saved && id !== player) stopped = true; // What was played on this page belongs to nobody any more.
  else if (id) [player, saved] = [id, true];
  else if (!player) {
    player = crypto.randomUUID();
    try {
      localStorage.setItem(ID, player);
      saved = true;
    } catch { /* storage may be blocked: a new player on every visit */ }
  }
  return !stopped;
}

/** `release`: that of Zombie attack; see world.ts. */
type State = { release: number; badges: string[]; upgrades: string[]; score: number; metres: number; streak: number };
let state: (() => State) | null = null;
/** Tells how to find out what the player has reached. It goes with every event, so a lost one does no harm. */
export function describe(how: () => State) { state = how; }

type Name = 'visit' | 'play' | 'time' | 'run' | 'night' | 'lot' | 'share' | 'error';
export type ModeName = 'defense' | 'olympics' | 'practice';
export function track(name: Name, data: Record<string, string | number> = {}, mode?: ModeName) {
  if (!sending() || !identify()) return;
  const body = JSON.stringify({ player, name, mode, data, touch: matchMedia('(pointer: coarse)').matches, state: state?.() });
  // keepalive: also gets through while the page is being closed. The game goes on whether it arrives or not.
  fetch('api/diagnostics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
}

/** Erases on the server what this browser has sent; returns whether that worked. */
export async function eraseStats() {
  const id = read(ID) ?? player;
  if (!id) return true;
  stopped = true;
  try {
    const answer = await fetch('api/diagnostics', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ player: id }), signal: AbortSignal.timeout(20_000) });
    stopped = answer.ok;
  } catch { stopped = false; }
  return stopped;
}
/** Everything that the game has saved in this browser, but the owner's key, without which the owner would count as a player, and that the statistics are off. */
export function forgetAll() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith('wafer-games.') && ![STATS_KEY, OFF].includes(key)) localStorage.removeItem(key);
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
  dropTime();
}
/** Also when the statistics are turned off or on, so that nothing from before is sent later. */
function dropTime() {
  seconds = frames = 0;
  counts = {};
}

/* ---------- Errors ---------- */
const seen = new Set<string>();
/** Each one once, and only a few, because one in the render loop would come back 60 times a second. */
export function trackError(e: unknown) {
  const message = String(e).slice(0, 200);
  if (!sending() || seen.has(message) || seen.size >= 5) return;
  seen.add(message);
  track('error', { message, stack: (e instanceof Error && e.stack || '').slice(0, 300) });
}
addEventListener('error', (e) => trackError(e.error ?? e.message));
addEventListener('unhandledrejection', (e) => trackError(e.reason));
