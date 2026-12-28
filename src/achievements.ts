import { sfx } from './audio';
import { AT, type Badge, type BadgeId, BADGES, NODE_GROUP } from './badges';
import { dismissible } from './dismiss';
import { gb, nodes, nodesKnown, type Others, progress, share } from './progress';
import { openNight } from './settings';
import { shrinking } from './shrink';
import { $ } from './dom';
import { keep, look, readNumber, SAVED } from './storage';

export { AT };

/* Which achievements have been earned, the toast for a new one, and the list of them all. */

const KEY = SAVED.achievements.name;
const done = new Set<BadgeId>();
/** Zombies bonked in all runs, since there have been achievements. */
let bonks = 0;
/** All fields as they were read, and the ids among them that this version does not know. A later one may have saved them in another tab, so they stay. */
let rest: Record<string, any> = {}, unknown: string[] = [];

/** Another tab may have saved more, so this comes before each use and each change. */
const load = () => look(KEY, (saved) => {
  const ids: unknown[] = Array.isArray(saved.done) ? saved.done : [];
  rest = saved;
  unknown = ids.filter((id): id is string => typeof id === 'string' && !BADGES.some((b) => b.id === id));
  done.clear();
  for (const { id } of BADGES) if (ids.includes(id)) done.add(id);
  bonks = typeof saved.bonks === 'number' && saved.bonks > 0 ? Math.floor(saved.bonks) : 0;
});
const save = () => keep(KEY, { ...rest, done: [...unknown, ...done], bonks });
/** The Night Shift stays open when a reset takes the achievement away that has opened it. */
const keepNight = () => { if (done.has('owner')) openNight(); };

/** Does nothing if it has been earned before, or while cheating. A quiet one gets no toast. */
export function award(id: BadgeId, quiet = false) {
  if (progress.cheating) return;
  load();
  if (done.has(id)) return;
  done.add(id);
  save();
  keepNight();
  if (quiet) return;
  waiting.push(BADGES.find((b) => b.id === id)!);
  if (waiting.length === 1) toast();
}
export function countBonk() {
  if (progress.cheating) return;
  load();
  bonks++;
  save();
  award('first');
  if (bonks >= AT.bonks) award('bonks');
}
/** Takes over what was reached on all devices together. */
export function adoptAchievements(ids: string[], bonked: number, others?: Others) {
  load();
  unknown = [];
  rest = { ...rest, others };
  done.clear();
  for (const { id } of BADGES) if (ids.includes(id)) done.add(id);
  bonks = bonked;
  save();
  keepNight();
  checkProgress(true);
}
/** For those that follow from the saved RAM and upgrades. */
export function checkProgress(quiet = false) {
  if (progress.has('arm')) award('dual-arm', quiet);
  if (progress.has('curtain') && progress.has('bar') && progress.has('mat')) award('sil3', quiet);
  if (progress.bought.length === nodes.length) award('full-tree', quiet);
  if (progress.lifetime >= AT.ram) award('ram', quiet);
  if (progress.node) award('n14', quiet);
}
/** To be called when the player has moved to another node, `to`, or gone back to the first one. */
export function moved(to: number) {
  if (to) award('n14');
  // Only for those who have been to a later node.
  else if (achievements.earned.includes('n14')) award('respin');
}

/** Pauses in the current run of Zombie attack. */
let pauses = 0;
export function newRun() { pauses = 0; }
export function countPause() {
  if (progress.cheating) return;
  pauses++;
  if (pauses >= AT.pauses) award('su');
}

/* ---------- Looks ---------- */

export function element(tag: string, text = '', className = '') {
  const e = document.createElement(tag);
  e.textContent = text;
  e.className = className;
  return e;
}
const SECRET = 'M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 18v.01';
function disc(icon: string) {
  const e = element('div', '', 'badge');
  e.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg>`;
  return e;
}

/** Those to announce, one after another; the first is on screen. */
const waiting: Badge[] = [];
function toast() {
  // The move to another node covers the page: it is announced when that is over.
  const move = shrinking();
  if (move) {
    void move.then(toast);
    return;
  }
  const { title, how, icon } = waiting[0];
  const box = element('div', '', 'toast done'), text = element('div');
  text.append(element('span', 'Achievement unlocked'), element('b', title), element('p', how));
  box.append(disc(icon), text);
  const next = () => {
    if (!box.isConnected) return; // Closed by the player in the moment it ran out.
    box.remove();
    waiting.shift();
    if (waiting.length) toast();
  };
  box.addEventListener('animationend', next);
  dismissible(box, next);
  $('toasts').append(box);
  sfx.award();
}

const dialog = $('badges') as HTMLDialogElement;
const counters: Partial<Record<BadgeId, () => { now: number; goal: number; text: string }>> = {
  bonks: () => ({ now: bonks, goal: AT.bonks, text: `${bonks} of ${AT.bonks}` }),
  ram: () => ({ now: progress.lifetime, goal: AT.ram, text: `${gb(progress.lifetime)} of ${gb(AT.ram)}` }),
  'full-tree': () => ({ now: progress.count, goal: nodes.length, text: `${progress.count} of ${nodes.length}` }),
};
function item(b: (typeof BADGES)[number]) {
  const got = done.has(b.id), secret = (b.group === 'Hidden' || ('secret' in b && b.secret === true)) && !got;
  const li = element('li', '', got ? 'done' : ''), text = element('div');
  li.dataset.id = b.id;
  text.style.flex = '1';
  text.append(element('b', secret ? '???' : b.title), element('p', secret ? 'Hidden until you earn it' : b.how));
  const count = !got && counters[b.id]?.();
  if (count) {
    const bar = document.createElement('progress');
    bar.max = count.goal;
    bar.value = count.now;
    bar.setAttribute('aria-label', b.title);
    text.append(element('p', count.text), bar);
  }
  li.append(disc(secret ? SECRET : b.icon), text);
  li.setAttribute('aria-label', `${got ? 'Earned' : 'Not earned'}: ${secret ? 'hidden achievement' : `${b.title}. ${b.how}`}`);
  return li;
}
const listed = () => BADGES.filter((b) => done.has(b.id) || (!('past' in b) && (b.group !== NODE_GROUP || nodesKnown())));
export const achievements = {
  get earned() { load(); return [...done]; },
  get bonks() { load(); return bonks; },
  /** How many of them this device has bonked itself; see `share`. */
  share(device: string, others: number) { load(); return share(bonks, rest.others, device, others); },
  /** Shows on the menu how many have been earned. */
  count() {
    load();
    $('badge-count').textContent = progress.cheating ? 'locked' : `${done.size} of ${listed().length}`;
  },
  open() {
    load();
    $('badges-locked').hidden = !progress.cheating;
    $('badge-list').replaceChildren(...[...new Set(BADGES.map((b) => b.group))].flatMap((group) => {
      const list = element('ul'), of = listed().filter((b) => b.group === group);
      list.append(...of.map(item));
      return of.length ? [element('h2', group), list] : [];
    }));
    dialog.showModal();
    dialog.scrollTop = 0;
  },
};
$('open-badges').addEventListener('click', achievements.open);
$('badges-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // The backdrop.
dialog.addEventListener('keydown', (e) => e.stopPropagation()); // Escape closes the dialog, and must not open the menu too.

load();
keepNight();
// What was achieved before there were achievements, as far as it was saved.
if (readNumber(SAVED.score.name) > 0) award('first', true);
if (readNumber(SAVED.metres.name) > AT.metres) award('die-shot', true);
checkProgress(true);
