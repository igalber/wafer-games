import type { Save } from './save';

/* What the browser keeps between visits. Neither the page nor the storage is touched when this is loaded. */

/** An item in the storage. `name` is in the browsers of players, so it can never change.
    `reset`: whether Reset progress erases it (`wipe`). `erase`: whether Delete all my data does (`forgetAll` in diagnostics.ts, which erases everything but those with `false`).
    `sync`: the fields of a save that bring it to the other devices of the player, or none. */
export interface Item { name: `wafer-games.${string}`; reset: boolean; erase: boolean; sync: readonly (keyof Save)[] }

/** Everything that is saved. Whatever is added here must be described in privacy.html if it is about the player; the tests check the other places (tests/unit/storage.test.ts and tests/browser/sync.spec.ts). */
export const SAVED = {
  /** RAM, the ids of the unlocked upgrades, and what was bought for the storeroom. */
  progress: { name: 'wafer-games.progress-2', reset: true, erase: true, sync: ['devices', 'owned', 'stock'] },
  /** The ids of those that were earned, and the zombies bonked in all runs. */
  achievements: { name: 'wafer-games.achievements-2', reset: true, erase: true, sync: ['devices', 'done'] },
  /** The best score of Zombie attack. */
  score: { name: 'wafer-games.best-score-2', reset: true, erase: true, sync: ['score'] },
  /** The best throw of Olympics. */
  metres: { name: 'wafer-games.best', reset: true, erase: true, sync: ['metres'] },
  /** The best streak of Practice. */
  streak: { name: 'wafer-games.best-streak', reset: true, erase: true, sync: ['streak'] },
  /** Every finished run of Zombie attack, and the ten best throws and streaks. */
  scores: { name: 'wafer-games.scores-2', reset: true, erase: true, sync: ['runs', 'throws', 'streaks'] },
  /** The cheats that are on; not there without any. */
  cheat: { name: 'wafer-games.cheat', reset: true, erase: true, sync: [] },
  /** The progress from before a sync link took over; see sync.ts. */
  backup: { name: 'wafer-games.backup', reset: true, erase: true, sync: [] },
  /** What the player sets in the options, with the time of each change, the nickname, the flag and the key of the World board. */
  options: { name: 'wafer-games.options', reset: false, erase: true, sync: ['settings'] },
  /** The key of the sync link, the id of this device in it, and what the other devices have added. It goes on after a reset, which reaches the other devices through it. */
  sync: { name: 'wafer-games.sync-2', reset: false, erase: true, sync: [] },
  /** The day of the last hint about the sync, empty before the first, `never` once there was a link. */
  syncHint: { name: 'wafer-games.sync-hint', reset: false, erase: true, sync: [] },
  /** Whether the fresh start has been made on this device, and told to the player; see fresh.ts. */
  freshStart: { name: 'wafer-games.fresh-start', reset: false, erase: true, sync: [] },
  /** What the World board has been told, and the results that wait for it. After a reset the lines there are erased with the key in it. */
  board: { name: 'wafer-games.board-2', reset: false, erase: true, sync: [] },
  /** The random id for the statistics. */
  player: { name: 'wafer-games.player', reset: false, erase: true, sync: [] },
  /** There while the player has the statistics off, and that must outlast everything. */
  noStats: { name: 'wafer-games.no-stats', reset: false, erase: false, sync: [] },
  /** The key of the statistics, only in the owner's browser, which would count as a player's without it. */
  statsKey: { name: 'wafer-games.stats-key', reset: false, erase: false, sync: [] },

  /* What the first release has left. Only fresh.ts reads it, and nothing writes it. */
  firstProgress: { name: 'wafer-games.progress', reset: true, erase: true, sync: [] },
  firstAchievements: { name: 'wafer-games.achievements', reset: true, erase: true, sync: [] },
  firstScore: { name: 'wafer-games.best-score', reset: true, erase: true, sync: [] },
  firstScores: { name: 'wafer-games.scores', reset: true, erase: true, sync: [] },
  /** Also erased when the link is left. */
  firstSync: { name: 'wafer-games.sync', reset: false, erase: true, sync: [] },
  firstBoard: { name: 'wafer-games.board', reset: false, erase: true, sync: [] },
} as const satisfies Record<string, Item>;

export function readNumber(key: string) {
  try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
}
export function saveNumber(key: string, value: number) {
  try { localStorage.setItem(key, String(value)); } catch { /* storage may be blocked */ }
}
