import { achievements, award, element } from './achievements';
import { COG, EARLY } from './badges';
import { NODES } from './balance';
import { flagOf } from './countries';
import { joinForm, nameOf } from './joining';
import { newKey } from './save';
import { nodesKnown, progress } from './progress';
import { openScores, scores } from './scores';
import { boardChosen, change, refreshSettings, settings } from './settings';
import { $ } from './dom';
import { follow, keep, look, SAVED } from './storage';
import { aliasOf, beats, boardId, BOARDS, type BoardMode, clockText, type Dated, type Entry, isNode, keepers, LINES, OLD_UNTIL, possible, type Row, RELEASE, TICKETS_SINCE, weekOf } from './world';

/* The World board: a tab of the high scores that everyone can see, from functions/api/board.ts.
   A player joins it by entering a name, which the options say next to the name, or here. Nothing is on it before that, and nothing is stored on the server.
   But every run, night and lot has a ticket, and the server signs a receipt for the best ones of whoever is not on the board. The browser keeps those (`Own`), and joining sends them.
   Leaving, in the options or here, erases the player's lines there; so does starting over. When the sync brings the lines of another device, those of this one are added to them.
   The game never waits for this: what could not be sent now goes the next time. */

const KEY = SAVED.board.name;
/** A result with the ticket of the run or lot that it is from, and the node that it was reached on. Without one it is from the version before there were nodes. */
type Played = { ticket: string; entry: Entry; node?: number };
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

/** What the server has signed for a player who is not on the board, or not yet; see functions/api/receipt.ts. */
type Receipt = Dated & { receipt: string; unproven: boolean };
/** Of this browser alone. Another item than `Told`, as an old version in another tab would drop what it does not know. */
type Own = {
  /** Becomes `settings.board` when the player joins, so that the tickets and receipts made for it stay good. */
  key: string;
  /** Whether it has become that. After leaving, there is a new one. */
  joined: boolean;
  /** The best of all time and of this week. */
  receipts: Partial<Record<BoardMode, Receipt[]>>;
  /** Results that wait for their receipt until the run or lot is over. */
  waiting: Partial<Record<BoardMode, Played>>;
  /** Whether the results from before there were tickets for everyone have been handed in, once and for all. */
  handed: boolean;
};
const newOwn = (key: string, joined: boolean, handed: boolean): Own => ({ key, joined, receipts: {}, waiting: {}, handed });
let mine = newOwn('', false, false);
function saveOwn(next: Partial<Own>) {
  mine = { ...mine, ...next };
  keep(SAVED.boardOwn.name, mine);
}
/** Read again each time, as `told`. Makes the key at the first call, and another one after the player has left. */
function own() {
  refreshSettings(); // Another tab may have joined with this key.
  look(SAVED.boardOwn.name, ({ key, joined, receipts, waiting, handed }) => {
    mine = { key: typeof key === 'string' ? key : '', joined: joined === true, receipts: Object(receipts), waiting: Object(waiting), handed: handed === true };
  });
  if (settings.board ? !mine.joined && mine.key === settings.board : mine.joined || !mine.key) {
    if (settings.board) saveOwn({ joined: true });
    else saveOwn(newOwn(newKey(), false, mine.handed));
  }
  return mine;
}
/** Forgets the results of this browser that are not on the board, those from before the tickets too. The next ones collect again. */
export function dropReceipts() {
  saveOwn(newOwn(settings.board || newKey(), !!settings.board, true));
}
/** The key that tickets are for. */
const keyNow = () => settings.board || own().key;

async function send(method: 'POST' | 'DELETE', body: object, to = 'board') {
  // This page would still know the old key, and nobody could erase what is sent with it now.
  if (!follow()) throw new Error('board: all was deleted in another tab');
  // keepalive: also gets through while the page is being closed.
  return fetch(`api/${to}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true, signal: AbortSignal.timeout(20_000) });
}

/* ---------- Tickets ---------- */

/** The ticket of what is being played now: signed by the server, with the time when it was asked for. Only results with one are accepted. */
const tickets: Partial<Record<BoardMode, { key: string; ticket: Promise<string | null> }>> = {};
const UNREACHED = 'The World board could not be reached, so this result does not count there.';
const UNSIGNED = 'The World board could not be reached, so this result cannot count there if you join.';
const LEFT = 'You left the World board after this began, so it does not count there. The next one will.';
const REFUSED = 'The World board did not accept this result.';
const LATER = 'Not on the World board yet. The game will try again.';
/** Of the run and the lot that are being played, each with an object of its own: the key for which no ticket was given, why a result is lost for the board, and the best result. */
const unplayed = () => ({ without: '', lost: '', best: null as Entry | null });
const now: Record<BoardMode, ReturnType<typeof unplayed>> = { defense: unplayed(), night: unplayed(), olympics: unplayed() };
/** To be called when a run or lot begins, with `fresh`; and in between, to try again if there is no ticket yet. */
export function begin(mode: BoardMode, fresh: boolean) {
  if (fresh) {
    delete tickets[mode];
    now[mode] = unplayed();
  }
  refreshSettings();
  if (progress.cheating) return;
  const key = keyNow();
  if (tickets[mode]?.key === key) return;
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
/** Keeps a result of the current run or lot for the next `updateBoard`, if it is better than what the board has, or what there is a receipt for. node: the one on which the run began; Olympics has none. */
export function record(mode: BoardMode, entry: Entry, node = 0) {
  const mine = tickets[mode], state = now[mode];
  refreshSettings();
  if (progress.cheating || entry[0] <= 0 || (mode === 'night' && !entry[1])) return;
  if (!state.best || beats(mode, entry, state.best)) state.best = entry;
  const better = (at: number) => {
    if (!settings.board) {
      const { receipts, waiting } = own(), result = { entry, at };
      return beats(mode, entry, waiting[mode]?.entry ?? [0]) && keepers(mode, [...receipts[mode] ?? [], result], Date.now()).includes(result);
    }
    const { sent, waiting } = told(), [week, ...before] = sent[mode] ?? [0, 0];
    return (week !== weekOf(at) || beats(mode, entry, before)) && beats(mode, entry, waiting[mode]?.entry ?? [0]);
  };
  storing = storing.then(async () => {
    const ticket = await mine?.ticket, key = keyNow();
    if (!ticket || mine?.key !== key) {
      if (better(Date.now())) state.lost = ticket || (mine?.key ?? state.without) !== key ? LEFT : settings.board ? UNREACHED : UNSIGNED;
      return;
    }
    if (!settings.board) {
      if (better(parseInt(ticket))) saveOwn({ waiting: { ...own().waiting, [mode]: { ticket, entry, node } } });
      return;
    }
    await tidy();
    if (better(parseInt(ticket))) remember({ key, waiting: { ...told().waiting, [mode]: { ticket, entry, node } } });
  }).catch(() => { state.lost = UNREACHED; }); // The old lines could not be erased; the next run counts again.
}
/** Counts the calls of `reportResult`, so that a slow answer does not write about an earlier result. */
let reports = 0;
/** To be called when a run or lot has ended, after `record`: sends the results, and writes into `note` why one that belongs on the board is not there, or cannot be added later. Whoever has opted out is not told.
    Those who are not on the board are invited in `host`; `best` is whether it was a personal best. */
export async function reportResult(mode: BoardMode, note: HTMLElement, host: HTMLElement, best: boolean) {
  const state = now[mode], mine = ++reports, invite = invites.get(host)!;
  refreshSettings();
  // Those who have opted out are asked only when they are among the first of this week.
  const asked = () => !settings.board && !boardChosen();
  note.textContent = '';
  invite.reset(mode);
  if (progress.cheating) return;
  if (asked()) invite.say(best ? BEST[mode] : '', RESULT);
  await updateBoard();
  if (mine !== reports || progress.cheating) return;
  if (settings.board || asked()) note.textContent = state.lost || (settings.board && told().waiting[mode] ? LATER : '');
  if (settings.board) return;
  if (state.lost) {
    if (asked()) invite.say('', RESULTS); // Not this one, but those before it and after it.
    return;
  }
  const place = state.best ? await wouldBe(mode, state.best).catch(() => 0) : 0; // Offline there is just no place.
  if (place && mine === reports && !settings.board) invite.say(`You are ${nth(place)} in the world this week!`, RESULT);
}

/* ---------- Receipts ---------- */

/** Asks for the receipt of a result, and keeps it if it is one of the best. Returns whether it was given; fails if the server could not be asked. */
async function sign(mode: BoardMode, result: Played | { at: number; entry: Entry }) {
  const { key } = own(), answer = await send('POST', { key, mode, ...result }, 'receipt');
  if (!answer.ok && answer.status !== 400) throw new Error(`receipt ${answer.status}`);
  if (!answer.ok) return false;
  const { receipt } = await answer.json(), { key: still, receipts } = own();
  if (typeof receipt !== 'string') throw new Error('receipt: none');
  const unproven = 'at' in result, at = unproven ? result.at : parseInt(result.ticket);
  if (still === key) saveOwn({ receipts: { ...receipts, [mode]: keepers(mode, [...receipts[mode] ?? [], { receipt, entry: result.entry, at, unproven }], Date.now()) } });
  return true;
}
/** Exchanges the tickets of what has been played for receipts. There is one try, as the time that it took counts too. */
async function signWaiting() {
  for (const mode of BOARDS) {
    const played = own().waiting[mode], state = now[mode];
    if (!played) continue;
    try {
      if (!await sign(mode, played)) state.lost = REFUSED;
    } catch { state.lost = UNSIGNED; }
    const { [mode]: left, ...waiting } = own().waiting;
    if (left?.ticket === played.ticket && left.entry[0] === played.entry[0]) saveOwn({ waiting });
  }
}
/** Once in each browser: hands in the best results from before the release with tickets for everyone. They get receipts too, marked as unproven. What could not be sent is tried again. */
async function handIn() {
  if (own().handed) return;
  if (Date.now() < OLD_UNTIL) {
    const { runs, nights, throws } = scores.rows, { key } = own(), { sent } = told();
    const all: Record<BoardMode, Dated[]> = {
      defense: runs.map(([at, score, wave, kills]) => ({ at, entry: [score, wave, kills] })),
      night: (nights ?? []).map(([at, ...entry]) => ({ at, entry })),
      olympics: throws.map(([at, metres]) => ({ at, entry: [metres] })),
    };
    for (const mode of BOARDS) {
      const old = keepers(mode, all[mode].filter((r) => r.at < TICKETS_SINCE && possible(mode, r.entry)), Date.now());
      for (const { at, entry } of old) {
        // What is on the board already need not go there again. What was sent in an earlier week says nothing about this one.
        const [week, ...before] = sent[mode] ?? [0, 0], there = !!settings.board && !beats(mode, entry, before) && (week === weekOf(Date.now()) || weekOf(at) < weekOf(Date.now()));
        if (!there) await sign(mode, { at, entry });
      }
    }
    if (own().key !== key) return;
  }
  saveOwn({ handed: true });
}
/** Puts what there are receipts for on the board, under the key that they were made for. Returns whether one was accepted. */
async function sendReceipts() {
  const { key } = own(), week = weekOf(Date.now());
  let any = false;
  for (const mode of BOARDS) for (const r of keepers(mode, own().receipts[mode] ?? [], Date.now())) {
    const taken = await post(key, { receipt: r.receipt });
    refreshSettings();
    const { key: still, receipts } = own();
    if (still !== key) return any;
    saveOwn({ receipts: { ...receipts, [mode]: (receipts[mode] ?? []).filter((o) => o.receipt !== r.receipt) } });
    if (!taken) continue;
    any = true;
    award('er');
    // Not one from before the tickets: the owner may take it off, and then a lower one has to get through. Nor one of an earlier week, as only this week's keeps others from being sent.
    const { key: known, sent } = told(), [sentIn, ...before] = sent[mode] ?? [0, 0];
    if (known === key && !r.unproven && weekOf(r.at) === week && (sentIn !== week || beats(mode, r.entry, before))) remember({ sent: { ...sent, [mode]: [week, ...r.entry] } });
  }
  return any;
}

const earlyAs = () => (achievements.earned.includes('cog') ? 2 : achievements.earned.includes('early') ? 1 : 0);
/** Sends a result, or only the name, the flag and the badge; returns whether it was accepted. */
async function post(key: string, result: { mode: BoardMode } & Played | { receipt: string } | null) {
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
  if (moving() && own().key === key) await sendReceipts();
  const into = moving() ? told().into : '';
  const answer = await send('DELETE', into ? { key, into } : { key });
  if (!answer.ok) throw new Error(`board ${answer.status}`);
  // Knows the new key at once, so that its lines are erased if the player has left meanwhile.
  if (told().key === key) remember(nothing(into));
}
/** Erases or moves what is under another key than the one that counts now. The sync may have brought that from another device: then the results of this browser go there too. */
async function tidy() {
  const key = settings.board;
  if (told().key !== key) await forget();
  if (!key || own().key === key) return;
  if (Object.values(own().receipts).some((list) => list.length)) {
    remember({ ...nothing(own().key), into: key });
    await forget();
  }
  if (settings.board === key) saveOwn(newOwn(key, true, own().handed));
}
async function level() {
  await storing;
  refreshSettings(); // Whoever has left in another tab is not put back.
  await signWaiting();
  await tidy();
  await handIn().catch(() => {}); // It has 30 days for it.
  const { board: key, name, country } = settings;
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
  if (own().key === key && await sendReceipts() && settings.board === key) remember({ profile }); // The name went along.
  if (settings.board !== key || told().profile === profile) return;
  await post(key, null);
  if (settings.board === key) remember({ profile });
}
/** Puts the player on the board, or takes them off it; returns whether the server knows. */
export function setBoard(on: boolean) {
  refreshSettings();
  if (on && !(settings.board && boardChosen())) change('board', keyNow());
  else if (!on && (settings.board || !boardChosen())) {
    change('board', '');
    dropReceipts();
  }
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
  if (settings.name && !boardChosen()) change('board', own().key);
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
    for (const i of invites.values()) i.settle();
    return fine;
  })();
}

/* ---------- The tab ---------- */

const status = $('world-status'), leave = $('world-leave') as HTMLButtonElement;
const spans = [...document.querySelectorAll<HTMLInputElement>('[name=span]')];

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
  $('world-me').replaceChildren(...player(name, settings.country, earlyAs()));
}
/** The node of a result. It has the colour that the upgrades have there. */
function chip(node: number) {
  const c = element('span', NODES[node].name, 'node');
  c.dataset.node = String(node);
  return c;
}
/** `cells` gives what stands after the name; `main` is the one that counts, which gets the chip, or -1 for a mode that is the same on every node. */
function list(title: string, head: string[], main: number, rows: Row[], me: string, cells: (r: Row) => string[]) {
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
    const rest = cells(r).map((c) => element('td', c));
    // Players who do not know nodes yet see nothing of them, not even at the results of others.
    if (main >= 0 && nodesKnown() && isNode(r.node)) rest[main].prepend(chip(r.node));
    tr.append(element('td', String(i + 1)), who, ...rest);
    return tr;
  }));
  table.append(thead, body);
  return [element('h2', title), table];
}
const isRow = (r: any): r is Row => !!r && typeof r.name === 'string' && typeof r.country === 'string' && Number.isFinite(r.value) && Number.isFinite(r.wave);

/** The public lists. Asking for them tells nothing about the player. */
async function ask(span: string) {
  const answer = await fetch(`api/board?span=${span}`, { signal: AbortSignal.timeout(20_000) });
  if (!answer.ok) throw new Error(`board ${answer.status}`);
  const all = await answer.json() as Record<BoardMode, unknown>;
  return (mode: BoardMode) => (Array.isArray(all[mode]) ? all[mode] : []).filter(isRow);
}
/** Counts the requests, so that a slow answer does not replace a newer one. */
let asked = 0;
async function load() {
  const mine = ++asked, span = spans.find((s) => s.checked)?.value ?? 'week';
  $('world-lists').replaceChildren(element('p', 'Loading…'));
  try {
    const rows = await ask(span), me = await shownName();
    const lists = [
      ...list('Zombie attack', ['Wave', 'Score'], 1, rows('defense'), me, (r) => [String(r.wave), r.value.toLocaleString('en')]),
      ...list('Night Shift', ['Time', 'Bonked'], 0, rows('night'), me, (r) => [clockText(r.value), String(r.wave)]),
      ...list('Olympics', ['Distance'], -1, rows('olympics'), me, (r) => [`${r.value.toFixed(1)} m`]),
    ];
    if (mine === asked) $('world-lists').replaceChildren(...lists);
  } catch {
    if (mine === asked) $('world-lists').replaceChildren(element('p', 'The World board could not be loaded. Check the connection and try again.'));
  }
}
async function show() {
  status.textContent = '';
  joining.fill();
  await drawMe();
  void load();
  if (!settings.board) return;
  await updateBoard();
  void load();
}
$('tab-world').addEventListener('click', () => void show());
for (const s of spans) s.addEventListener('change', () => void load());

/** The button that was pressed goes away, so the focus moves on to what came of it. */
async function press(on: boolean, done: string, failed: string) {
  const told = chooseBoard(on);
  await drawMe();
  status.textContent = await told ? done : failed;
  if (!$('scores-world').hidden && (document.activeElement === document.body || !document.activeElement?.checkVisibility())) status.focus();
  await load();
}
const joining = joinForm($('world-out'), () => press(true, 'You have joined. Your best results so far are included.', NOT_SENT));
leave.addEventListener('click', async () => {
  leave.disabled = true;
  await press(false, 'You have left, and your results are erased from the board.', 'Your results could not be erased yet. The game tries again the next time it is opened.');
  leave.disabled = false;
  joining.fill();
});
// Nothing is asked for before the click, so the menu does not wait for it.
$('open-world').addEventListener('click', () => {
  for (const s of spans) s.checked = s.value === 'week';
  openScores($('tab-world'));
});

/* ---------- The invitation in the results ---------- */

const RESULT = 'Show the world your result.', RESULTS = 'Show the world your results.', NOT_SENT = 'Not sent yet. The game tries again after your next run.';
const BEST: Record<BoardMode, string> = { defense: 'Your best run yet!', night: 'Your longest night yet!', olympics: 'Your farthest throw yet!' };
const nth = (n: number) => `${n}${n > 3 && n < 21 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
/** What joining would put on the board of this week. */
function bestOfWeek(mode: BoardMode) {
  const at = Date.now();
  return keepers(mode, own().receipts[mode] ?? [], at).find((r) => weekOf(r.at) === weekOf(at))?.entry;
}
/** The place on the board of this week that joining would give, if this result is good enough for the list too; otherwise 0. */
async function wouldBe(mode: BoardMode, entry: Entry) {
  const mine = bestOfWeek(mode);
  if (!mine) return 0;
  const rows = (await ask('week'))(mode), rank = (e: Entry) => 1 + rows.filter((r) => !beats(mode, e, [r.value, r.wave])).length;
  return rank(entry) <= LINES && rank(mine) <= LINES ? rank(mine) : 0;
}
/** The place that a result has got, or 0 if it is not in the list. Names are not unique, so all of the line is compared. */
async function placeOf(mode: BoardMode, [value, wave = 0]: Entry) {
  const rows = (await ask('week'))(mode), me = await shownName();
  return 1 + rows.findIndex((r) => r.name === me && r.country === settings.country && r.value === value && r.wave === wave);
}
function invitation(host: HTMLElement) {
  const words = host.querySelector('p')!, head = words.querySelector('b')!, line = words.querySelector('span')!, button = host.querySelector('button')!;
  let mode: BoardMode = 'defense', joined = false;
  const say = (title: string, text: string) => {
    head.textContent = title;
    line.textContent = text;
    host.hidden = false;
  };
  const open = (on: boolean) => {
    button.hidden = on;
    form.hidden = !on;
  };
  const { form, fill, focus } = joinForm(host, async () => {
    const mine = reports, entry = bestOfWeek(mode), any = Object.values(own().receipts).some((list) => list.length);
    joined = true;
    const fine = await chooseBoard(true), place = fine && entry ? await placeOf(mode, entry).catch(() => 0) : 0;
    if (mine !== reports) return;
    const focused = form.contains(document.activeElement);
    form.hidden = true;
    say('', !fine ? NOT_SENT : place ? `You are on the board: ${nth(place)} this week.` : any ? 'You are on the board.' : 'You have joined. Your next results will be on the board.');
    if (focused) words.focus();
  });
  button.addEventListener('click', () => {
    open(true);
    fill();
    form.scrollIntoView({ block: 'nearest' });
    focus();
  });
  // What is typed is not for the weapons and FOUPs, and Escape closes the form rather than opening the menu.
  form.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key !== 'Escape' || joined) return;
    open(false);
    button.focus();
  });
  return {
    say,
    /** For the next result, which has to ask for the invitation again. */
    reset(next: BoardMode) {
      mode = next;
      joined = false;
      host.hidden = true;
      open(false);
    },
    /** The player may have joined elsewhere, or left again. */
    settle() { if (joined !== !!settings.board) host.hidden = true; },
  };
}
const invites = new Map([$('over-invite'), $('lot-invite')].map((host) => [host, invitation(host)]));
