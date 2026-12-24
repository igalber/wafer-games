import { sfx } from './audio';
import { AT, type Badge, type BadgeId, BADGES } from './badges';
import { gb, nodes, progress } from './progress';
import { $, readNumber } from './stage';

export { AT };

/* Which achievements have been earned, the toast for a new one, and the list of them all. */

const KEY = 'wafer-games.achievements';
const done = new Set<BadgeId>();
/** Zombies bonked in all runs, since there have been achievements. */
let bonks = 0;
/** Wafers broken in all runs and lots, since they are counted. */
let shattered = 0;

function load() {
  let saved: { done?: unknown; bonks?: unknown; shattered?: unknown } = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* blocked or damaged storage: start afresh */ }
  if (Array.isArray(saved.done)) for (const { id } of BADGES) if (saved.done.includes(id)) done.add(id);
  const whole = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0);
  bonks = whole(saved.bonks);
  shattered = whole(saved.shattered);
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ done: [...done], bonks, shattered })); } catch { /* storage may be blocked */ }
}

/** Does nothing if it has been earned before, or while cheating. A quiet one gets no toast. */
export function award(id: BadgeId, quiet = false) {
  if (done.has(id) || progress.cheating) return;
  done.add(id);
  save();
  if (quiet) return;
  waiting.push(BADGES.find((b) => b.id === id)!);
  if (waiting.length === 1) toast();
}
export function countBonk() {
  if (progress.cheating) return;
  bonks++;
  save();
  award('first');
  if (bonks >= AT.bonks) award('bonks');
}
export function countShattered() {
  if (progress.cheating) return;
  shattered++;
  save();
}
/** Takes over what was reached on all devices together. */
export function adoptAchievements(ids: string[], counted: { bonks: number; shattered: number }) {
  done.clear();
  for (const { id } of BADGES) if (ids.includes(id)) done.add(id);
  ({ bonks, shattered } = counted);
  save();
  checkProgress(true);
}
/** For those that follow from the saved RAM and upgrades. */
export function checkProgress(quiet = false) {
  if (progress.level('arm')) award('dual-arm', quiet);
  if (progress.level('curtain') && progress.level('bar') && progress.level('mat')) award('sil3', quiet);
  if (progress.count === nodes.length) award('full-tree', quiet);
  if (progress.lifetime >= AT.ram) award('ram', quiet);
}

/* ---------- Looks ---------- */

function element(tag: string, text = '', className = '') {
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
  const { title, how, icon } = waiting[0];
  const box = element('div', '', 'toast done'), text = element('div');
  text.append(element('span', 'Achievement unlocked'), element('b', title), element('p', how));
  box.append(disc(icon), text);
  box.addEventListener('animationend', () => {
    box.remove();
    waiting.shift();
    if (waiting.length) toast();
  });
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
  const got = done.has(b.id), secret = b.group === 'Hidden' && !got;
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
export const achievements = {
  get earned() { return [...done]; },
  get counted() { return { bonks, shattered }; },
  /** Shows on the menu how many have been earned, and what was broken and bonked on the way. */
  count() {
    $('badge-count').textContent = progress.cheating ? 'locked' : `${done.size} of ${BADGES.length}`;
    $('menu-shattered').textContent = shattered.toLocaleString('en');
    $('menu-bonked').textContent = bonks.toLocaleString('en');
  },
  open() {
    $('badges-locked').hidden = !progress.cheating;
    $('badge-list').replaceChildren(...[...new Set(BADGES.map((b) => b.group))].flatMap((group) => {
      const list = element('ul');
      list.append(...BADGES.filter((b) => b.group === group).map(item));
      return [element('h2', group), list];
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
// What was achieved before there were achievements, as far as it was saved.
if (readNumber('wafer-games.best-score') > 0) award('first', true);
if (readNumber('wafer-games.best') > AT.metres) award('die-shot', true);
checkProgress(true);
