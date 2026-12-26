import { achievements, award, element } from './achievements';
import { COG, EARLY } from './badges';
import { flagOf } from './countries';
import { newKey } from './save';
import { progress } from './progress';
import { boardChosen, change, refreshSettings, settings } from './settings';
import { $ } from './dom';
import { follow, keep, look, SAVED } from './storage';
import { aliasOf, beats, boardId, BOARDS, type BoardMode, clockText, type Entry, type Row, RELEASE, weekOf } from './world';

/* The World board: a tab of the high scores that everyone can see, from functions/api/board.ts.
   A player joins it by entering a name, which the options say next to the name, or here. Nothing is sent before that.
   Leaving, in the options or here, erases the player's lines there; so does starting over. When the sync brings the lines of another device, those of this one are added to them.
   The game never waits for this: what could not be sent now goes the next time. */

const KEY = SAVED.board.name;
/** A result with the ticket of the run or lot that it is from. */
type Played = { ticket: string; entry: Entry };
type Told = {
  /** The key that the server knows. */
  key: string;
  /** Name, flag and month, as last sent. */
  profile: string;
  /** The week of the last result of each mode that got through, and that result. */
  sent: Partial<Record<BoardMode, [week: number, ...Entry]>>;
  /** Results that did not get through yet. */
  waiting: Partial<Record<BoardMode, Played>>;
  /** The key that is to get the results of `key`, if any; see `carryOver`. */
  into: string;
};
const nothing = (key = ''): Told => ({ key, profile: '', sent: {}, waiting: {}, into: '' });
let last = nothing();
/** Read again each time, as another tab may have told the board something, or left it a result to send. */
function told() {
  look(KEY, ({ key, profile, sent, waiting, into }) => {
    last = typeof key === 'string' ? { key, profile: String(profile), sent: Object(sent), waiting: Object(waiting), into: typeof into === 'string' ? into : '' } : nothing();
  });
  return last;
}
function remember(next: Partial<Told>) {
  last = { ...told(), ...next };
  keep(KEY, last);
}

async function send(method: 'POST' | 'DELETE', body: object, to = 'board') {
  // This page would still know the old key, and nobody could erase what is sent with it now.
  if (!follow()) throw new Error('board: all was deleted in another tab');
  // keepalive: also gets through while the page is being closed.
  return fetch(`api/${to}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true, signal: AbortSignal.timeout(20_000) });
}

/* ---------- Tickets ---------- */

/** The ticket of what is being played now: signed by the server, with the time when it was asked for. Only results with one are accepted, so those from before joining are not. */
const tickets: Partial<Record<BoardMode, { key: string; ticket: Promise<string | null> }>> = {};
const UNREACHED = 'The World board could not be reached, so this result does not count there.';
const JOINED_LATER = 'You joined the World board after this began, so it does not count there. The next one will.';
const REFUSED = 'The World board did not accept this result.';
const LATER = 'Not on the World board yet. The game will try again.';
/** Of the run and the lot that are being played, each with an object of its own: the key for which no ticket was given, and why a result is lost for the board. */
const now: Record<BoardMode, { without: string; lost: string }> = { defense: { without: '', lost: '' }, night: { without: '', lost: '' }, olympics: { without: '', lost: '' } };
/** To be called when a run or lot begins, with `fresh`; and in between, to try again if there is no ticket yet. */
export function begin(mode: BoardMode, fresh: boolean) {
  if (fresh) {
    delete tickets[mode];
    now[mode] = { without: '', lost: '' };
  }
  refreshSettings();
  const key = settings.board;
  if (!key || progress.cheating || tickets[mode]?.key === key) return;
  const mine = tickets[mode] = { key, ticket: send('POST', { key, mode }, 'ticket').then(async (answer) => {
    const { ticket } = answer.ok ? await answer.json() : {};
    return typeof ticket === 'string' ? ticket : null;
  }).catch(() => null) };
  void mine.ticket.then((t) => {
    if (t || tickets[mode] !== mine) return;
    delete tickets[mode];
    now[mode].without = key;
  });
}
let storing = Promise.resolve();
/** Keeps a result of the current run or lot for the next `updateBoard`, if it is better than what the board has. */
export function record(mode: BoardMode, entry: Entry) {
  const mine = tickets[mode], state = now[mode];
  refreshSettings();
  if (!settings.board || progress.cheating || entry[0] <= 0 || (mode === 'night' && !entry[1])) return;
  const better = (at: number) => {
    const { sent, waiting } = told(), [week, ...before] = sent[mode] ?? [0, 0];
    return (week !== weekOf(at) || beats(mode, entry, before)) && beats(mode, entry, waiting[mode]?.entry ?? [0]);
  };
  storing = storing.then(async () => {
    const ticket = await mine?.ticket, key = settings.board;
    if (!key) return;
    if (!ticket || mine?.key !== key) {
      if (better(Date.now())) state.lost = !ticket && (mine?.key ?? state.without) === key ? UNREACHED : JOINED_LATER;
      return;
    }
    if (told().key !== key) await forget();
    if (better(parseInt(ticket))) remember({ key, waiting: { ...told().waiting, [mode]: { ticket, entry } } });
  }).catch(() => { state.lost = UNREACHED; }); // The old lines could not be erased; the next run counts again.
}
/** To be called when a run or lot has ended, after `record`: sends the results, and writes into `place` why one that belongs on the board is not there. */
export async function reportResult(mode: BoardMode, place: HTMLElement) {
  const state = now[mode];
  place.textContent = '';
  await updateBoard();
  if (state !== now[mode] || !settings.board || progress.cheating) return;
  place.textContent = state.lost || (told().waiting[mode] ? LATER : '');
}

const earlyAs = () => (achievements.earned.includes('cog') ? 2 : achievements.earned.includes('early') ? 1 : 0);
/** Sends a result, or only the name, the flag and the badge; returns whether it was accepted. */
async function post(key: string, result: { mode: BoardMode } & Played | null) {
  const { name, country } = settings, answer = await send('POST', { key, name, country, early: earlyAs(), result: result && { ...result, release: RELEASE } });
  // 400: it will not be accepted the next time either.
  if (!answer.ok && answer.status !== 400) throw new Error(`board ${answer.status}`);
  return answer.ok;
}
/** To be called when the sync has brought another key than `was`: the results of this device are the same player's, so they go to the new lines. In every other case a key that is no longer used takes its results with it. */
export function carryOver(was: string) {
  const { board } = settings, { into, key } = told();
  if (was && board && was !== board && was === (into || key)) remember({ into: board });
}
/** Erases the lines of a key that is no longer used, or moves them to the one that has taken its place. */
async function forget() {
  const { key } = told(), moving = () => !!told().into && told().into === settings.board;
  if (!key) return;
  // Their tickets are for the old key.
  if (moving()) for (const mode of BOARDS) {
    const played = told().waiting[mode];
    if (played) await post(key, { mode, ...played });
  }
  const into = moving() ? told().into : '';
  const answer = await send('DELETE', into ? { key, into } : { key });
  if (!answer.ok) throw new Error(`board ${answer.status}`);
  // Knows the new key at once, so that its lines are erased if the player has left meanwhile.
  if (told().key === key) remember(nothing(into));
}
async function level() {
  await storing;
  refreshSettings(); // Whoever has left in another tab is not put back.
  const { board: key, name, country } = settings;
  if (told().key !== key) await forget();
  if (!key) return;
  // The month, so that the server hears once a month from those who still play, and keeps them.
  const profile = JSON.stringify([name, country, new Date().toISOString().slice(0, 7), earlyAs()]);
  if (told().key !== key) remember(nothing(key)); // Before anything is sent, so that it can be erased even if the answer gets lost.
  for (const mode of BOARDS) {
    const played = told().waiting[mode];
    if (!played) continue;
    const state = now[mode], taken = await post(key, { mode, ...played });
    refreshSettings();
    if (settings.board !== key) return;
    if (taken) {
      remember({ profile });
      award('er');
    } else state.lost = REFUSED;
    // A better one may have come in meanwhile.
    const { sent, waiting: { ...waiting } } = told();
    if (waiting[mode]?.ticket === played.ticket && waiting[mode].entry[0] === played.entry[0]) delete waiting[mode];
    remember({ waiting, ...(taken && { sent: { ...sent, [mode]: [weekOf(parseInt(played.ticket)), ...played.entry] } }) });
  }
  if (told().profile === profile) return;
  await post(key, null);
  if (settings.board === key) remember({ profile });
}
/** Puts the player on the board, or takes them off it; returns whether the server knows. */
export function setBoard(on: boolean) {
  if (on !== !!settings.board || !boardChosen()) change('board', on ? newKey() : '');
  return updateBoard();
}
let onChoice = () => {};
/** For the sync, which cannot be imported here: called when the player has joined or left. */
export const whenChosen = (then: () => void) => { onChoice = then; };
/** To be called when the player has chosen it. The synced devices hear of it at once. */
export function chooseBoard(on: boolean) {
  const told = setBoard(on);
  onChoice();
  return told;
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
function pin(early: number) {
  const cog = early === 2, p = element('span', '', cog ? 'pin cog' : 'pin');
  p.setAttribute('role', 'img');
  p.setAttribute('aria-label', p.title = cog ? 'Cog of the Month Award' : 'Early Adopter');
  p.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${cog ? COG : EARLY}"/></svg>`;
  return p;
}
function player(name: string, country: string, early: number) {
  const b = element('b', name); // Typed by a stranger: only ever as text.
  return [...(country ? [flag(country)] : []), b, ...(early ? [pin(early)] : [])];
}
async function drawMe() {
  const name = await shownName();
  $('world-out').hidden = !!settings.board;
  $('world-in').hidden = !settings.board;
  for (const id of ['world-preview', 'world-me']) $(id).replaceChildren(...player(name, settings.country, earlyAs()));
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
    who.append(...player(r.name, r.country, r.early));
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
    const rows = (mode: BoardMode) => (Array.isArray(all[mode]) ? all[mode] : []).filter(isRow);
    const lists = [
      ...list('Zombie attack', ['Wave', 'Score'], rows('defense'), me, (r) => [String(r.wave), r.value.toLocaleString('en')]),
      ...list('Night Shift', ['Time', 'Bonked'], rows('night'), me, (r) => [clockText(r.value), String(r.wave)]),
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
  const told = chooseBoard(on);
  await drawMe();
  status.textContent = await told ? done : failed;
  button.disabled = false;
  await load();
}
join.addEventListener('click', () => void press(join, true, 'You have joined. Your next runs and throws count.', 'Not sent yet. The game tries again after your next run.'));
leave.addEventListener('click', () => void press(leave, false, 'You have left, and your results are erased from the board.', 'Your results could not be erased yet. The game tries again the next time it is opened.'));
