import type { Save } from './save';

/* What the browser keeps between visits, and how it is read and saved. Neither the page nor the storage is touched when this is loaded. */

/** An item in the storage. `name` is in the browsers of players, so it can never change.
    `reset`: whether Reset progress erases it (`wipe`). `erase`: whether Delete all my data does (`forgetAll` in diagnostics.ts, which erases everything but those with `false`).
    `sync`: the fields of a save that bring it to the other devices of the player, or none. */
export interface Item { name: `wafer-games.${string}`; reset: boolean; erase: boolean; sync: readonly (keyof Save)[] }

/** Everything that is saved. Whatever is added here must be described in privacy.html if it is about the player; the tests check the other places (tests/unit/storage.test.ts and tests/browser/sync.spec.ts). */
export const SAVED = {
  /** RAM, the ids of the unlocked upgrades, and what was bought for the storeroom, all of the node that the player is on, which shows in the ids; how far the player has got there, and what stays after leaving a node: see `bank` in progress.ts. With a sync link also how much of the RAM is from the other devices, which each device keeps for itself; see `Others` in progress.ts. */
  progress: { name: 'wafer-games.progress-3', reset: true, erase: true, sync: ['devices', 'owned', 'stock', 'path'] },
  /** The ids of those that were earned, and the zombies bonked in all runs, with a sync link also how many of them on the other devices. */
  achievements: { name: 'wafer-games.achievements-2', reset: true, erase: true, sync: ['devices', 'done'] },
  /** The best score of Zombie attack. */
  score: { name: 'wafer-games.best-score-2', reset: true, erase: true, sync: ['score'] },
  /** The best throw of Olympics. */
  metres: { name: 'wafer-games.best', reset: true, erase: true, sync: ['metres'] },
  /** The best streak of Practice. */
  streak: { name: 'wafer-games.best-streak', reset: true, erase: true, sync: ['streak'] },
  /** Every finished run of Zombie attack, and the ten best throws and streaks. */
  scores: { name: 'wafer-games.scores-2', reset: true, erase: true, sync: ['runs', 'throws', 'streaks'] },
  /** The ten longest Night Shifts. An item of its own, as a version that does not know it, open in another tab, would drop it from the one before. */
  nights: { name: 'wafer-games.nights', reset: true, erase: true, sync: ['nights'] },
  /** There once this device has told the player that the Night Shift is open. Not synced, as a save has no room for more: each device says it once. It stays open after a reset, so it is not told again. */
  nightTold: { name: 'wafer-games.night-told', reset: false, erase: true, sync: [] },
  /** The cheats that are on; not there without any. */
  cheat: { name: 'wafer-games.cheat', reset: true, erase: true, sync: [] },
  /** The progress from before a sync link took over; see sync.ts. */
  backup: { name: 'wafer-games.backup', reset: true, erase: true, sync: [] },
  /** What the player sets in the options, with the time of each change, the nickname, the flag and the key of the World board; also whether the Night Shift is open, which a reset does not take back. */
  options: { name: 'wafer-games.options', reset: false, erase: true, sync: ['settings'] },
  /** There while the sound is muted. Not synced: whether it may be heard depends on where the device is. */
  muted: { name: 'wafer-games.muted', reset: false, erase: true, sync: [] },
  /** The key of the sync link, the id of this device in it, and what the other devices have added. It goes on after a reset, which reaches the other devices through it. */
  sync: { name: 'wafer-games.sync-3', reset: false, erase: true, sync: [] },
  /** The day of the last hint about the sync, empty before the first, `never` once there was a link. */
  syncHint: { name: 'wafer-games.sync-hint', reset: false, erase: true, sync: [] },
  /** Whether the fresh start has been made on this device, and told to the player; see fresh.ts. */
  freshStart: { name: 'wafer-games.fresh-start', reset: false, erase: true, sync: [] },
  /** What the World board has been told, and the results that wait for it. After a reset the lines there are erased with the key in it. */
  board: { name: 'wafer-games.board-2', reset: false, erase: true, sync: [] },
  /** The key of this browser for the World board before the player has joined it, and the results that the server has signed for it; see board.ts. Reset progress erases them with the results. Not synced: a device that gets the key of another one moves its results there. */
  boardOwn: { name: 'wafer-games.board-own', reset: true, erase: true, sync: [] },
  /** The random id for the statistics. */
  player: { name: 'wafer-games.player', reset: false, erase: true, sync: [] },
  /** There while the player has the statistics off, and that must outlast everything. */
  noStats: { name: 'wafer-games.no-stats', reset: false, erase: false, sync: [] },
  /** The key of the statistics, only in the owner's browser, which would count as a player's without it. */
  statsKey: { name: 'wafer-games.stats-key', reset: false, erase: false, sync: [] },

  /* The same two from before there were nodes. `bringOver` reads them once, and nothing writes them: a tab that still has the old version open goes on with them, and counts for the sync as a device that is behind. */
  secondProgress: { name: 'wafer-games.progress-2', reset: true, erase: true, sync: [] },
  /** Also erased when the link is left. */
  secondSync: { name: 'wafer-games.sync-2', reset: false, erase: true, sync: [] },

  /* What the first release has left. Only fresh.ts reads it, and nothing writes it. */
  firstProgress: { name: 'wafer-games.progress', reset: true, erase: true, sync: [] },
  firstAchievements: { name: 'wafer-games.achievements', reset: true, erase: true, sync: [] },
  firstScore: { name: 'wafer-games.best-score', reset: true, erase: true, sync: [] },
  firstScores: { name: 'wafer-games.scores', reset: true, erase: true, sync: [] },
  /** Also erased when the link is left. */
  firstSync: { name: 'wafer-games.sync', reset: false, erase: true, sync: [] },
  firstBoard: { name: 'wafer-games.board', reset: false, erase: true, sync: [] },
} as const satisfies Record<string, Item>;

/* The game may be open in several tabs. What is saved counts, and what a page has in memory is only a copy of it: `look` renews the copy before each use and each change, so that `keep` adds only this change,
   and no tab undoes what was reached, set or erased in another. */

const stored = (name: string) => { try { return localStorage.getItem(name); } catch { return null; } };
/** What could not be saved, as the storage is blocked or full, and what was there instead. It counts until the page is closed, or another tab saves something. */
const unsaved = new Map<string, { text: string; over: string | null }>();
export function read(name: string) {
  const text = stored(name), mine = unsaved.get(name);
  return mine && mine.over === text ? mine.text : text;
}
export function write(name: string, text: string) {
  if (gone) return;
  try {
    localStorage.setItem(name, text);
    unsaved.delete(name);
  } catch { unsaved.set(name, { text, over: stored(name) }); }
}
export function drop(name: string) {
  unsaved.delete(name);
  seen.delete(name);
  try { localStorage.removeItem(name); } catch { /* storage may be blocked */ }
}
/** Takes over the progress and the sync link of the version before, at its first start only. Both at once: the progress says how much of it came through that link. */
export function bringOver() {
  if (read(SAVED.progress.name) !== null) return;
  for (const [from, to] of [[SAVED.secondSync, SAVED.sync], [SAVED.secondProgress, SAVED.progress]] as const) {
    const text = read(from.name);
    if (text !== null && read(to.name) === null) write(to.name, text);
  }
}
export const readNumber = (name: string) => Number(read(name)) || 0;
export const saveNumber = (name: string, value: number) => write(name, String(value));

/** The items that this page has a copy of, as it has last seen or saved them. They are only ever erased together with everything else. */
const seen = new Map<string, string | null>();
/** Calls `take` with an item that is new to this page or has changed since: empty if there is none, or it is damaged. Returns whether it was called. */
export function look(name: string, take: (saved: Record<string, any>) => void) {
  const text = read(name), before = seen.get(name);
  if (text === before) return false;
  if (text === null && before) {
    letGo();
    return false;
  }
  seen.set(name, text);
  let saved = {};
  try { saved = Object(JSON.parse(text ?? '{}')); } catch { /* damaged: start afresh */ }
  take(saved);
  return true;
}
/** Saves an item of which this page has a copy. */
export function keep(name: string, value: object) {
  const text = JSON.stringify(value);
  seen.set(name, text);
  write(name, text);
}

let gone = false;
/** Another tab has started over or deleted everything, and this page still has it in memory. So it saves nothing more, and is loaded again. */
function letGo() {
  if (gone) return;
  gone = true;
  location.reload();
}
/** To be called when another tab has saved or erased something, or may have. Returns false if this page has to let go of what it knows. */
export function follow(e?: StorageEvent) {
  if (e?.key === null || (e?.newValue === null && seen.get(e.key!)) || [...seen].some(([name, text]) => text && read(name) === null)) letGo();
  return !gone;
}
