import { BADGES } from './badges';
import { dismissible } from './dismiss';
import { clean, FIRST_UPGRADES, FRESH_ERA, honours, keepDone } from './save';
import { change, settings } from './settings';
import { SAVED } from './storage';

/* The fresh start: with the storeroom everyone starts Zombie attack from scratch, once on each device. Olympics, Practice and the options stay, with their achievements, and those who had come far get an achievement for it.
   What is saved has other names since then (`-2`). So the save of the first release stays as it was, as a backup, and a tab that still has the old version open cannot write over the new one.
   Must be the first import of main.ts, as the other modules read what is saved as soon as they are loaded (it needs only the options before that, which stay). The saves of linked devices are renewed in the same way, see `renew` in save.ts. */

const KEY = SAVED.freshStart.name, DONE = 'done', UNREAD = 'unread';
const read = (key: string): Record<string, any> => {
  try { return Object(JSON.parse(localStorage.getItem(key) ?? '{}')); } catch { return {}; } // Damaged.
};
const write = (key: string, value: object) => localStorage.setItem(key, JSON.stringify(value));
const PLAYED = [SAVED.firstProgress, SAVED.cheat, SAVED.firstScore, SAVED.metres, SAVED.streak, SAVED.firstScores].map((item) => item.name);

try {
  if (!localStorage.getItem(KEY)) {
    const played = PLAYED.some((key) => localStorage.getItem(key) !== null);
    let count = 0;
    if (played) {
      const { owned, levels } = read(SAVED.firstProgress.name), { done } = read(SAVED.firstAchievements.name);
      // The oldest saves have levels instead of upgrades.
      count = Array.isArray(owned) ? new Set(owned).size : Object.values(Object(levels)).reduce<number>((sum, n) => sum + (Number(n) || 0), 0);
      write(SAVED.achievements.name, { done: keepDone(Array.isArray(done) ? done : [], count), bonks: 0 });
      const { throws, streaks } = read(SAVED.firstScores.name);
      write(SAVED.scores.name, { runs: [], throws, streaks });
      localStorage.removeItem(SAVED.cheat.name);
    }
    const link = read(SAVED.firstSync.name);
    if (link.key) write(SAVED.sync.name, { ...link, era: FRESH_ERA, since: clean(link).since, others: {} });
    // The World board of Zombie attack starts again too, so nothing has been sent to it, and what is waiting is from before. Olympics goes on.
    const board = read(SAVED.firstBoard.name);
    if (board.key) write(SAVED.board.name, { ...board, sent: { ...board.sent, defense: undefined }, waiting: { ...board.waiting, defense: undefined } });
    localStorage.setItem(KEY, played ? `${UNREAD} ${count}` : DONE);
  }
} catch { /* storage may be blocked: nothing was saved either */ }

/** How many of the old upgrades the player had, or null when there is nothing to tell here. */
function unread() {
  try {
    const [state, count] = (localStorage.getItem(KEY) ?? '').split(' ');
    return state === UNREAD ? Number(count) || 0 : null;
  } catch { return null; }
}
const remember = (state: string) => { try { localStorage.setItem(KEY, state); } catch { /* told again */ } };

/** The save of the linked devices, from before the fresh start, had so many upgrades. */
export function foundOld(upgrades: number) {
  const count = unread();
  if (count !== null && upgrades > count) remember(`${UNREAD} ${upgrades}`);
}

/** Tells returning players of the fresh start: with a dialog those who had more than 20% of the upgrades, and with a small note the others. Once per player, so linked devices call it only when they are level. `told` runs when it has been seen. */
export function tellFresh(told: () => void) {
  let count = unread();
  if (count === null) return;
  if (settings.freshTold) return remember(DONE);
  if (document.getElementById('menu')!.hidden || document.querySelector('dialog[open]')) return; // At the next visit.
  const seen = () => {
    remember(DONE);
    change('freshTold', true);
    told();
  };
  // Another device may have been the one with the upgrades, and have brought the award.
  const done: unknown[] = read(SAVED.achievements.name).done ?? [];
  while (count < FIRST_UPGRADES && honours(count).length < ['early', 'cog'].filter((id) => done.includes(id)).length) count++;
  if (count <= FIRST_UPGRADES * 0.2) {
    const note = document.createElement('div');
    note.id = 'fresh-note';
    note.className = 'toast';
    note.innerHTML = '<div><span>New release</span><b>Zombie attack is updated</b><p>New upgrades, a storeroom, and a fresh start for everyone.</p></div>';
    note.addEventListener('animationend', () => note.remove());
    dismissible(note, () => note.remove());
    document.getElementById('toasts')!.append(note);
    return seen();
  }
  const dialog = document.getElementById('fresh') as HTMLDialogElement, award = document.getElementById('fresh-award')!;
  const best = BADGES.find((b) => b.id === honours(count!).at(-1));
  award.hidden = !best;
  if (best) {
    award.querySelector('b')!.textContent = best.title + (best.title.endsWith('Award') ? '' : ' award');
    award.querySelector('span')!.textContent = String(Math.min(100, Math.floor(count / FIRST_UPGRADES * 100)));
  }
  document.getElementById('fresh-close')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('keydown', (e) => e.stopPropagation()); // Escape closes the dialog, and must not open the menu too.
  dialog.addEventListener('close', seen);
  dialog.showModal();
}
