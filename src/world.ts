import { bossPlan, HEADSHOT, isBossWave, KINDS, PAUSE, reward, SPREAD, wavePlan } from './balance';

/* The rules of the World board, for both sides: board.ts in the game and functions/api/board.ts. Touches neither the page nor the network. */

export const BOARDS = ['defense', 'olympics'] as const;
export type BoardMode = (typeof BOARDS)[number];
/** Zombie attack: score, wave, zombies bonked. Olympics: metres. */
export type Entry = number[];
/** Zombie attack began again with the fresh start. Results of the first release are kept under the old name, and never shown; whoever has the old version open cannot send any more. */
export const RELEASE = 2;
/** What a mode is called in the database. */
export const stored = (mode: BoardMode) => (mode === 'defense' ? `defense-${RELEASE}` : mode);
/** What the board shows of a player in one line. early: 1 with the achievement Early Adopter, 2 with Cog of the Month too. */
export type Row = { name: string; country: string; value: number; wave: number; early: number };
/** Lines of each list. */
export const LINES = 20;

const DAY = 86_400_000;
/** Weeks start on Monday, 0:00 UTC, for everyone. The number 0 stands for all time. */
export const weekOf = (at: number) => Math.floor((Math.floor(at / DAY) + 3) / 7);

/** The farthest throw with every upgrade is 89 m. */
const FARTHEST = 95;
const LAST_WAVE = 100;
/** No zombie is farther away than this many units when it drops. */
const FAR = 120;
const RICHEST = reward(FAR) * HEADSHOT * Math.max(...Object.entries(KINDS).map(([kind, k]) => (kind === 'boss' ? 0 : k.score)));

/** Whether the game can give such a result at all. A forged one can still be within these limits: the game runs on the player's device, so nothing here proves that it was played. */
export function possible(mode: BoardMode, entry: unknown): entry is Entry {
  if (!Array.isArray(entry) || !entry.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)) return false;
  if (mode === 'olympics') return entry.length === 1 && entry[0] <= FARTHEST;
  const [score, wave, kills] = entry;
  if (entry.length !== 3 || !entry.every(Number.isInteger) || wave > LAST_WAVE) return false;
  // Every earlier wave was cleared to the last zombie. A boss is one more, and calls others twice at most.
  let least = 0, most = 0, bosses = 0;
  for (let n = 1; n <= wave; n++) {
    // The first waves are smaller for new players.
    const boss = isBossWave(n) ? 1 : 0, count = wavePlan(n).count + boss;
    if (n < wave) least += wavePlan(n, true).count + boss;
    most += count + boss * 2 * bossPlan(n).calls;
    bosses += boss;
  }
  return kills >= least && kills <= most && score >= kills * reward(0) && score <= kills * RICHEST + bosses * reward(FAR) * KINDS.boss.score * HEADSHOT;
}

/** The farthest a boosted throw gets in a second, in metres. */
const FASTEST = 25;
/** The least seconds a player needs for a result. Zombies of a wave come one after another however fast they drop, and the game never runs faster than the clock; a slow device only takes longer. */
export function quickest(mode: BoardMode, [value, wave]: Entry) {
  if (mode === 'olympics') return value / FASTEST;
  let seconds = 0;
  for (let n = 1; n < wave; n++) {
    seconds += Math.min(...[false, true].map((gentle) => {
      const { count, interval } = wavePlan(n, gentle);
      return (count - 1) * interval;
    })) * SPREAD[0] + PAUSE;
  }
  return seconds;
}

/** The key is known only to the player's devices. The server keeps this id made from it, so that nobody who reads the database could change an entry. */
export async function boardId(key: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`wafer-games board ${key}`));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
const JOBS = ['Etcher', 'Stepper', 'Implanter', 'Sputter', 'Aligner', 'Scanner', 'Polisher', 'Prober', 'Coater', 'Annealer', 'Loader', 'Dicer', 'Bonder', 'Reticle', 'Photon', 'Plasma'];
/** The name of a player who gave none. */
export const aliasOf = (id: string) => `${JOBS[parseInt(id[0], 16)]}-${1000 + (parseInt(id.slice(1, 9), 16) % 9000)}`;
