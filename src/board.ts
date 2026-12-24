import { element } from './achievements';
import { flagOf } from './countries';
import { newKey } from './save';
import { scores } from './scores';
import { boardChosen, change, settings } from './settings';
import { $ } from './stage';
import { aliasOf, boardId, BOARDS, type BoardMode, type Row, weekOf } from './world';

/* The World board: a tab of the high scores that everyone can see, from functions/api/board.ts.
   A player joins it by entering a name, which the options say next to the name, or here. Nothing is sent before that.
   Leaving, in the options or here, erases the player's lines there; so does starting over.
   The game never waits for this: what could not be sent now goes the next time. */

const KEY = 'wafer-games.board';
/** What the server has been told: the key it knows, and the last message of each mode that got through. */
let told = { key: '', sent: {} as Partial<Record<BoardMode, string>> };
try {
  const { key, sent } = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {};
  if (typeof key === 'string') told = { key, sent: Object(sent) };
} catch { /* blocked or damaged storage: everything is sent once more */ }
function remember(next: typeof told) {
  told = next;
  try { localStorage.setItem(KEY, JSON.stringify(told)); } catch { /* storage may be blocked */ }
}

const send = (method: 'POST' | 'DELETE', body: object) =>
  // keepalive: also gets through while the page is being closed.
  fetch('api/board', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true, signal: AbortSignal.timeout(20_000) });

async function level() {
  const { board: key, name, country } = settings;
  if (told.key && told.key !== key) {
    const answer = await send('DELETE', { key: told.key });
    if (!answer.ok) throw new Error(`board ${answer.status}`);
    remember({ key: '', sent: {} });
  }
  if (!key) return;
  const today = new Date(), week = weekOf(today.getTime());
  for (const mode of BOARDS) {
    const best = scores.forBoard(mode, week);
    if (!best) continue;
    const { now, ever } = best;
    // The month, so that the server hears once a month from those who still play, and keeps them.
    const message = JSON.stringify([name, country, ever, now && [week, now], today.toISOString().slice(0, 7)]);
    if (told.sent[mode] === message) continue;
    if (told.key !== key) remember({ key, sent: {} }); // Before it is sent, so that it can be erased even if the answer gets lost.
    const answer = await send('POST', { key, name, country, mode, week, now, ever });
    if (settings.board !== key) return;
    // 400: it will not be accepted the next time either.
    if (!answer.ok && answer.status !== 400) throw new Error(`board ${answer.status}`);
    remember({ key, sent: { ...told.sent, [mode]: message } });
  }
}
/** Puts the player on the board, or takes them off it; returns whether the server knows. */
export function setBoard(on: boolean) {
  if (on !== !!settings.board || !boardChosen()) change('board', on ? newKey() : '');
  return updateBoard();
}
/** A name that was entered puts the player on the board, but not one who has left it. */
export function joinByName() {
  if (settings.name && !boardChosen()) change('board', newKey());
}
/** What the switch shows. Also on for those without a name who have not opted out, as a name will put them on the board. */
export const onBoard = () => !!settings.board || (!settings.name && !boardChosen());
/** After starting over: whoever was on the board stays on it, with new lines. The old ones are erased once the page is loaded again. */
export function renewBoard() {
  if (settings.board) change('board', newKey());
}
let running: Promise<boolean> | null = null, again = false;
/** Tells the server what is new. To be called after a run or a lot, and when a setting changes. Never fails; returns whether all of it got through. */
export function updateBoard(): Promise<boolean> {
  again = true;
  return running ??= (async () => {
    let fine = true;
    while (again) {
      again = false;
      fine = await level().then(() => true, () => false);
    }
    running = null;
    return fine;
  })();
}

/* ---------- The tab ---------- */

const status = $('world-status'), join = $('world-join') as HTMLButtonElement, leave = $('world-leave') as HTMLButtonElement;
const spans = [...document.querySelectorAll<HTMLInputElement>('[name=span]')];
const countryName = new Intl.DisplayNames(['en'], { type: 'region' });
export const nameOf = (code: string) => countryName.of(code) ?? code;

/** What the others see of this player. */
const shownName = async () => settings.name || (settings.board ? aliasOf(await boardId(settings.board)) : 'a made-up nickname');

export function flag(code: string) {
  const f = element('span', flagOf(code));
  f.className = 'flag';
  f.setAttribute('role', 'img');
  f.setAttribute('aria-label', nameOf(code));
  f.title = nameOf(code);
  return f;
}
function player(name: string, country: string) {
  const b = element('b', name); // Typed by a stranger: only ever as text.
  return country ? [flag(country), b] : [b];
}
async function drawMe() {
  const name = await shownName();
  $('world-out').hidden = !!settings.board;
  $('world-in').hidden = !settings.board;
  for (const id of ['world-preview', 'world-me']) $(id).replaceChildren(...player(name, settings.country));
}
function list(title: string, head: string[], rows: Row[], me: string, cells: (r: Row) => string[]) {
  if (!rows.length) return [element('h2', title), element('p', 'Nobody yet. Be the first.')];
  const table = element('table'), top = element('tr'), thead = element('thead'), body = element('tbody');
  table.setAttribute('aria-label', `${title}, world`);
  for (const text of ['#', 'Player', ...head]) {
    const th = element('th', text);
    th.setAttribute('scope', 'col');
    top.append(th);
  }
  thead.append(top);
  body.append(...rows.map((r, i) => {
    const tr = element('tr'), who = element('td');
    who.append(...player(r.name, r.country));
    // Names are not unique, so together with the flag.
    if (settings.board && r.name === me && r.country === settings.country) tr.className = 'me';
    tr.append(element('td', String(i + 1)), who, ...cells(r).map((c) => element('td', c)));
    return tr;
  }));
  table.append(thead, body);
  return [element('h2', title), table];
}
const isRow = (r: any): r is Row => !!r && typeof r.name === 'string' && typeof r.country === 'string' && Number.isFinite(r.value) && Number.isFinite(r.wave);

/** Counts the requests, so that a slow answer does not replace a newer one. */
let asked = 0;
async function load() {
  const mine = ++asked, span = spans.find((s) => s.checked)?.value ?? 'week';
  $('world-lists').replaceChildren(element('p', 'Loading…'));
  try {
    const answer = await fetch(`api/board?span=${span}`, { signal: AbortSignal.timeout(20_000) });
    if (!answer.ok) throw new Error(`board ${answer.status}`);
    const all = await answer.json() as Record<BoardMode, unknown>, me = await shownName();
    const rows = (mode: BoardMode) => (all[mode] as unknown[]).filter(isRow);
    const lists = [
      ...list('Zombie attack', ['Wave', 'Score'], rows('defense'), me, (r) => [String(r.wave), r.value.toLocaleString('en')]),
      ...list('Olympics', ['Distance'], rows('olympics'), me, (r) => [`${r.value.toFixed(1)} m`]),
    ];
    if (mine === asked) $('world-lists').replaceChildren(...lists);
  } catch {
    if (mine === asked) $('world-lists').replaceChildren(element('p', 'The World board could not be loaded. Check the connection and try again.'));
  }
}
async function show() {
  status.textContent = '';
  await drawMe();
  void load();
  if (!settings.board) return;
  await updateBoard();
  void load();
}
$('tab-world').addEventListener('click', () => void show());
for (const s of spans) s.addEventListener('change', () => void load());

async function press(button: HTMLButtonElement, on: boolean, done: string, failed: string) {
  button.disabled = true;
  const told = setBoard(on);
  await drawMe();
  status.textContent = await told ? done : failed;
  button.disabled = false;
  await load();
}
join.addEventListener('click', () => void press(join, true, 'You are on the board. New bests are added by themselves.', 'Not sent yet. The game tries again after your next run.'));
leave.addEventListener('click', () => void press(leave, false, 'You have left, and your results are erased from the board.', 'Your results could not be erased yet. The game tries again the next time it is opened.'));
