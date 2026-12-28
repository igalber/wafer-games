import { bossPlan, HEADSHOT, isBossWave, KINDS, NIGHT, nightBoss, nightPlan, NODES, PAUSE, reward, SPREAD, wavePlan } from './balance';

/* The rules of the World board, for both sides: board.ts in the game and functions/api/board.ts. Touches neither the page nor the network. */

export const BOARDS = ['defense', 'night', 'olympics'] as const;
export type BoardMode = (typeof BOARDS)[number];
/** Zombie attack: score, wave, zombies bonked. Night Shift: whole seconds, zombies bonked. Olympics: metres. */
export type Entry = number[];
/** Whether a result is better than another one of the same mode. In the Night Shift the zombies count when the time is the same. */
export const beats = (mode: BoardMode, a: Entry, b: Entry) => a[0] > b[0] || (mode === 'night' && a[0] === b[0] && a[1] > (b[1] ?? 0));
/** Minutes and seconds, for the Night Shift. */
export const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
/** Zombie attack began again with the fresh start. Results of the first release are kept under the old name, and never shown; whoever has the old version open cannot send any more. */
export const RELEASE = 2;
/** What a mode is called in the database. */
export const stored = (mode: BoardMode) => (mode === 'defense' ? `defense-${RELEASE}` : mode);
/** What the board shows of a player in one line. value: the score, seconds or metres; wave: zombies bonked in the Night Shift, 0 in Olympics. early: 1 with the achievement Early Adopter, 2 with Cog of the Month too. node: where the result was reached, a place in NODES. */
export type Row = { name: string; country: string; value: number; wave: number; early: number; node: number };
/** Lines of each list. */
export const LINES = 20;

const DAY = 86_400_000;
/** Weeks start on Monday, 0:00 UTC, for everyone. The number 0 stands for all time. */
export const weekOf = (at: number) => Math.floor((Math.floor(at / DAY) + 3) / 7);

/** The release from which on every run, night and lot has a ticket, whether the player is on the board or not. A few days late on purpose: each browser hands its old results in once, at its first start after the release, so that being late lets nothing new in, but being early would lose what was played in between.
    Results from before it are taken without one, once for each browser and marked as `unproven`, but only until `OLD_UNTIL`. */
export const TICKETS_SINCE = Date.parse('2027-01-02T00:00Z');
export const OLD_UNTIL = TICKETS_SINCE + 30 * DAY;

/** A result, and when it was begun. */
export type Dated = { entry: Entry; at: number };
/** Of these results the best of all time and the best of the week of `now`, which may be the same one. Of two that are as good, the first. */
export function keepers<T extends Dated>(mode: BoardMode, all: T[], now: number): T[] {
  const best = (list: T[]) => list.slice(1).reduce((a, b) => (beats(mode, b.entry, a.entry) ? b : a), list[0]);
  return [...new Set([best(all), best(all.filter((r) => weekOf(r.at) === weekOf(now)))])].filter((r) => r !== undefined);
}

/** The farthest throw with every upgrade is 89 m. */
const FARTHEST = 95;
const LAST_WAVE = 100;
/** Zombies that walk at once, at most; see `spawn` in zombies.ts, with room for a boss. */
const FLOOR = 70;
/** No zombie is farther away than this many units when it drops. */
const FAR = 120;
const RICHEST = reward(FAR) * HEADSHOT * Math.max(...Object.entries(KINDS).map(([kind, k]) => (kind === 'boss' ? 0 : k.score)));

/** The zombies up to and with this wave: how many dropped at least, as every earlier wave was cleared to the last one, how many there can be on this node, and how many of them are bosses. */
function crowd(wave: number, node: number) {
  let least = 0, most = 0, bosses = 0;
  for (let n = 1; n <= wave; n++) {
    // The first waves are smaller for new players, and the first node has the smallest. A boss is one more, and calls others twice at most.
    const boss = isBossWave(n) ? 1 : 0, count = wavePlan(n, false, node).count + boss;
    if (n < wave) least += wavePlan(n, true).count + boss;
    most += count + boss * 2 * bossPlan(n).calls;
    bosses += boss;
  }
  return { least, most, bosses };
}

/** Seconds of a night that nobody can last. */
const LAST_NIGHT = 3600;
/** The zombies of a night of so many seconds: how many can have come in, and how many must have dropped. */
function nightCrowd(seconds: number, node: number) {
  const { first, every } = NIGHT.boss;
  let come = 0;
  for (let t = 0; t <= seconds; t++) come += 1 / nightPlan(t).interval;
  let most = come * NODES[node].count / SPREAD[0] + 2;
  for (let n = 0; first + n * every <= seconds; n++) most += 1 + 2 * bossPlan(nightBoss(n)).calls;
  // At most so many are on the floor at once. When it is full, fewer come in than otherwise, but whoever stands before a full floor has not much longer.
  return { least: Math.max(1, come / SPREAD[1] * 0.6 - FLOOR), most };
}

/** Whether it is a place in NODES. */
export const isNode = (node: unknown): node is number => typeof node === 'number' && Number.isInteger(node) && node >= 0 && node < NODES.length;
/** Whether the game can give such a result at all. A forged one can still be within these limits: the game runs on the player's device, so nothing here proves that it was played.
    node: where it was played, a place in NODES; Olympics is the same on all of them. */
export function possible(mode: BoardMode, entry: unknown, node: unknown = 0): entry is Entry {
  if (!isNode(node)) return false;
  if (!Array.isArray(entry) || !entry.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)) return false;
  if (mode === 'olympics') return entry.length === 1 && entry[0] <= FARTHEST;
  if (mode === 'night') {
    const [seconds, kills] = entry;
    if (entry.length !== 2 || !entry.every(Number.isInteger) || seconds > LAST_NIGHT) return false;
    const { least, most } = nightCrowd(seconds, node);
    return kills >= least && kills <= most;
  }
  const [value, wave, kills] = entry, score = value / NODES[node].score;
  if (entry.length !== 3 || !entry.every(Number.isInteger) || wave > LAST_WAVE) return false;
  const { least, most, bosses } = crowd(wave, node);
  return kills >= least && kills <= most && score >= kills * reward(0) && score <= kills * RICHEST + bosses * reward(FAR) * KINDS.boss.score * HEADSHOT;
}

/** The farthest a boosted throw gets in a second, in metres. */
const FASTEST = 25;
/** The least seconds a player needs for a result. Zombies of a wave come one after another however fast they drop, and the game never runs faster than the clock; a slow device only takes longer, and so does a later node, with more zombies. */
export function quickest(mode: BoardMode, [value, wave]: Entry) {
  if (mode === 'olympics') return value / FASTEST;
  if (mode === 'night') return value;
  let seconds = 0;
  for (let n = 1; n < wave; n++) {
    seconds += Math.min(...[false, true].map((gentle) => {
      const { count, interval } = wavePlan(n, gentle);
      return (count - 1) * interval;
    })) * SPREAD[0] + PAUSE;
  }
  return seconds;
}

/** From where on a possible result looks forged. Scripted players, even with every upgrade, get 50 points a zombie at most, never need less than 1.7 times `quickest`, and have never got past wave 31; their first throw lands after 5.8 seconds.
    Their longest night is 13 minutes, with 0.6 of the zombies that can come at most. */
const ODD = { points: 75, pace: 1.5, wave: 31, metres: 90, seconds: 5, night: 900, crowd: 0.8 };
/** Why a result that was accepted looks forged, for the owner at /stats. Nothing is refused for it: a very good player can look the same, and with a slow connection at the start a run seems shorter than it was.
    seconds: from the beginning of the run or lot until the result arrived; null for results from before that was kept. node: as for `possible`. */
export function doubts(mode: BoardMode, [value, wave]: Entry, seconds: number | null, node = 0) {
  const found: string[] = [];
  if (mode === 'olympics') {
    if (value > ODD.metres) found.push('farther than any known throw');
    if (seconds !== null && seconds < ODD.seconds) found.push('unusually fast');
    return found;
  }
  if (mode === 'night') {
    if (value > ODD.night) found.push(`longer than ${ODD.night / 60} minutes`);
    if (wave > 40 && wave > nightCrowd(value, node).most * ODD.crowd) found.push('too many zombies for its time');
    return found;
  }
  if (value / NODES[node].score > crowd(wave, node).most * ODD.points) found.push('too many points for its wave');
  if (seconds !== null && seconds < quickest(mode, [value, wave]) * ODD.pace) found.push('unusually fast');
  if (wave > ODD.wave) found.push(`past wave ${ODD.wave}`);
  return found;
}

/** The key is known only to the player's devices. The server keeps this id made from it, so that nobody who reads the database could change an entry. */
export async function boardId(key: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`wafer-games board ${key}`));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
const JOBS = ['Etcher', 'Stepper', 'Implanter', 'Sputter', 'Aligner', 'Scanner', 'Polisher', 'Prober', 'Coater', 'Annealer', 'Loader', 'Dicer', 'Bonder', 'Reticle', 'Photon', 'Plasma'];
/** The name of a player who gave none. */
export const aliasOf = (id: string) => `${JOBS[parseInt(id[0], 16)]}-${1000 + (parseInt(id.slice(1, 9), 16) % 9000)}`;
