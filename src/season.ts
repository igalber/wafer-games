import { clean, honours, SEASON_ERA } from './save';

/* The second season: with the storeroom everyone starts from scratch, once on each device. Only the achievements and the options stay, and those who had come far get an achievement for it.
   Must be the first import of main.ts, as the other modules read what is saved as soon as they are loaded. The saves of linked devices are renewed in the same way, see `renew` in save.ts. */

const PRE = 'wafer-games.', KEY = `${PRE}season`, NOW = '2', UNREAD = '2 unread';
const read = (key: string): Record<string, any> => {
  try { return Object(JSON.parse(localStorage.getItem(PRE + key) ?? '{}')); } catch { return {}; } // Damaged.
};
const write = (key: string, value: object) => localStorage.setItem(PRE + key, JSON.stringify(value));
const GONE = ['progress', 'cheat', 'best-score', 'best', 'best-streak', 'scores'];

try {
  if (!localStorage.getItem(KEY)) {
    const played = GONE.some((key) => localStorage.getItem(PRE + key) !== null);
    if (played) {
      const { owned, levels } = read('progress'), { done } = read('achievements');
      // The oldest saves have levels instead of upgrades.
      const count = Array.isArray(owned) ? new Set(owned).size : Object.values(Object(levels)).reduce<number>((sum, n) => sum + (Number(n) || 0), 0);
      write('achievements', { done: [...new Set([...(Array.isArray(done) ? done : []), ...honours(count)])], bonks: 0 });
      for (const key of GONE) localStorage.removeItem(PRE + key);
    }
    const link = read('sync');
    if (link.key) write('sync', { ...link, era: SEASON_ERA, since: clean(link).since, others: {} });
    // The World board of Zombie attack starts again too, so nothing has been sent to it, and what is waiting is from before. Olympics goes on.
    const board = read('board');
    if (board.key) write('board', { ...board, sent: { ...board.sent, defense: undefined }, waiting: { ...board.waiting, defense: undefined } });
    localStorage.setItem(KEY, played ? UNREAD : NOW);
  }
} catch { /* storage may be blocked: nothing was saved either */ }

/** Tells those who have lost something, until they have closed it. */
export function tellSeason() {
  try { if (localStorage.getItem(KEY) !== UNREAD) return; } catch { return; }
  const dialog = document.getElementById('season') as HTMLDialogElement, got: unknown[] = read('achievements').done ?? [];
  document.getElementById('season-early')!.hidden = !got.includes('early');
  document.getElementById('season-cog')!.hidden = !got.includes('cog');
  document.getElementById('season-close')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('keydown', (e) => e.stopPropagation()); // Escape closes the dialog, and must not open the menu too.
  dialog.addEventListener('close', () => { try { localStorage.setItem(KEY, NOW); } catch { /* shown again */ } });
  if (!document.querySelector('dialog[open]')) dialog.showModal();
}
