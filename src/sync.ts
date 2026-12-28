import { achievements, adoptAchievements } from './achievements';
import { carryOver, dropReceipts, whenChosen } from './board';
import { foundOld } from './fresh';
import { installed } from './install';
import { acceptName } from './names';
import { gb, progress } from './progress';
import { clean, keyIn, type Keys, keysOf, linkTo, merge, newDevice, newKey, nextEra, nodeOf, renew, same, type Save, seal, FRESH_ERA, total, unseal, upgradesOf, withoutRam, worth } from './save';
import { scores } from './scores';
import { adoptSettings, boardChosen, settings, settingsNow } from './settings';
import { shareButtons, SITE_URL } from './share';
import { $ } from './dom';
import { drop, follow, read as readItem, readNumber, SAVED, saveNumber, write } from './storage';

/* Syncing the devices of a player. The player makes a secret link; every device that has opened it keeps level with the save on the server
   (functions/api/save.ts), which cannot read it. The game never waits for this: what could not be sent now goes with the next save. */

const KEY = SAVED.sync.name, HINTED = SAVED.syncHint.name, NEVER = 'never', BACKUP = SAVED.backup.name;
const RECORDS = { score: SAVED.score.name, metres: SAVED.metres.name, streak: SAVED.streak.name } as const;
/** Milliseconds between two saves while playing. More often would use up the requests of a day sooner; see DAILY in the function. */
const EVERY = 60_000;
/** How long a device that stops syncing waits for the server, in ms. */
const PATIENCE = 6_000;

/** What this browser remembers. `others`: what the other devices had added to the counters when their part was last taken over; the rest is from here. */
interface Link { key: string; device: string; era: number; since: number; others: Save['devices'] }
let link = readLink();
let keys: { of: string; keys: Promise<Keys> } | null = null;
/** The save on the server, as it was last seen. */
let known: { version: number; save: Save } | null = null;

function readLink(): Link | null {
  try {
    const saved = JSON.parse(readItem(KEY) ?? 'null');
    if (!keyIn(`#sync=${saved?.key}`) || typeof saved.device !== 'string') return null;
    const { era, since, devices } = clean({ era: saved.era, since: saved.since, devices: saved.others });
    return { key: saved.key, device: saved.device, era, since, others: devices };
  } catch {
    return null;
  }
}
function setLink(next: Link | null) {
  link = next;
  if (next) {
    write(KEY, JSON.stringify(next));
    write(HINTED, NEVER); // Whoever has a link needs no hint, also after leaving it.
  } else for (const { name } of [SAVED.sync, SAVED.secondSync, SAVED.firstSync]) drop(name); // Also those of earlier versions.
}
/** Another tab may have left the link, joined another one or started over, and this one must neither bring back what was before nor count anything twice. So the link is read again before each use.
    Returns whether it is still the one with this key. */
function linked(key = link?.key) {
  const saved = follow() ? readLink() : null, changed = saved?.key !== link?.key;
  link = saved;
  if (changed) {
    known = null;
    stale = true;
    show();
  }
  return !!link && link.key === key;
}
function cached(key: string) {
  if (keys?.of !== key) keys = { of: key, keys: keysOf(key) };
  return keys.keys;
}

/** What has been reached, but for the counters. With a cheat on, it is still what was really reached. */
const reached = () => ({
  ...progress.rows, done: achievements.earned,
  score: readNumber(RECORDS.score), metres: readNumber(RECORDS.metres), streak: readNumber(RECORDS.streak),
  ...scores.rows,
});
/** All of it, as this device knows it. */
function collect(l: Link): Save {
  // Once the player has left a node here, the others have added no RAM yet.
  const others = progress.era > l.era ? withoutRam(l.others) : l.others, [ram, bonks] = total(others);
  return clean({
    era: Math.max(l.era, progress.era), since: l.since,
    devices: { ...others, [l.device]: [progress.share(l.device, ram), achievements.share(l.device, bonks)] },
    ...reached(),
    settings: settingsNow(),
  });
}
/** Puts what a save has in the place of what was reached here. `afresh`: also of the runs, which are otherwise added. `l`: the link it comes with. `era`: see `progress.era`. */
function put(all: Save, afresh: boolean, era: number, l?: Link) {
  const [ram, bonks] = total(all.devices), others = l && total(l.others);
  progress.adopt(ram, all, era, others && [l.device, others[0]]);
  adoptAchievements(all.done, bonks, others && [l.device, others[1]]);
  for (const [what, key] of Object.entries(RECORDS)) saveNumber(key, all[what as keyof typeof RECORDS]);
  scores.adopt(all, afresh);
}
/** Takes over what other devices have added. Upgrades change with it, so not in the middle of a run. Returns whether there was anything. */
export function takeOver() {
  if (!link || !linked() || !known) return false;
  const before = collect(link), all = merge(before, known.save), { board } = settings;
  // Either the player has started over, or left a node, which only takes what belongs to it.
  const afresh = all.era !== link.era && all.since > link.since, left = all.era !== link.era && !afresh;
  const { [link.device]: _, ...others } = all.devices, next = { ...link, era: all.era, since: all.since, others };
  if (afresh) backUp(); // Not if another tab has made it, or the player has started over in that one: then the link has the era already.
  else if (all.era > before.era) drop(BACKUP); // There is no way back from this.
  put(all, afresh, afresh ? 0 : left ? all.era : progress.era, next);
  setLink(next); // Last: until then, what is saved without its own count of the others goes by the old one.
  adoptSettings(all.settings);
  if (afresh) dropReceipts(); // Starting over erases the results instead.
  else carryOver(board);
  if (left) showBackup();
  return !same(before, collect(next));
}

/* ---------- The backup ---------- */

/* What this device had before it joined a link, or before a player started over on another device, which erases it here too. So a wrong link can be undone.
   Only one is kept, in this browser, without the options and the keys. `wipe` and `forgetAll` erase it. */

function readBackup() {
  try {
    const { at, save } = JSON.parse(localStorage.getItem(BACKUP) ?? 'null'), kept = clean(save, true);
    return worth(kept) ? { day: new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(at), save: kept } : null;
  } catch { return null; } // There is none, or the storage is blocked or damaged.
}
/** To be called before anything is taken over. Never replaces a backup by a poorer one, such as what is left after starting over. */
function backUp() {
  const save = clean({ devices: { dhere: [progress.lifetime, achievements.bonks] }, ...reached() }, true), kept = readBackup();
  if (!worth(save) || (kept && worth(kept.save) > worth(save))) return;
  try { localStorage.setItem(BACKUP, JSON.stringify({ at: Date.now(), save })); } catch { /* storage may be blocked or full */ }
  showBackup();
}

/* ---------- The server ---------- */

class Refused extends Error {
  constructor(readonly status: number) { super(`save ${status}`); }
}
async function ask(method: 'POST' | 'PUT' | 'DELETE', body: object) {
  // keepalive: also gets through while the page is being closed.
  const answer = await fetch('api/save', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true, signal: AbortSignal.timeout(20_000) });
  if (!answer.ok && answer.status !== 409) throw new Refused(answer.status);
  return answer;
}
async function read(answer: Response, k: Keys) {
  const { version, data } = await answer.json() as { version: number; data: string };
  const save = await unseal(k, data);
  if (save.era < FRESH_ERA) foundOld(save.owned.length);
  return { version, save: renew(save) };
}

/** The shell. `free`: whether progress may change now; `changed`: shows it once it has, and ends a run that is under way. */
interface Shell { ready: Promise<void>; free(): boolean; pause(): void; changed(): void }
let shell: Shell;
/** While this device is about to stop syncing: it only tells the others what it has, and takes nothing over any more. */
let parting = false;
function settle() {
  if (!parting && shell.free() && takeOver()) shell.changed();
}

/** Whether the save on the server may have changed since it was seen. */
let stale = true, loadedAt = 0;
async function level(l: Link) {
  const k = await cached(l.key);
  for (let tries = 0; tries < 5; tries++) {
    if (!known || stale) {
      stale = false;
      const save = await read(await ask('POST', { id: k.id }), k);
      if (!linked(l.key)) return;
      known = save;
      loadedAt = Date.now();
    }
    if (!linked(l.key)) return;
    settle();
    const next = merge(collect(link!), known.save);
    if (same(next, known.save)) return;
    const answer = await ask('PUT', { id: k.id, version: known.version, data: await seal(k, next) });
    const conflict = answer.status === 409; // Another device was faster: on with what it has stored.
    const save = conflict ? await read(answer, k) : { version: (await answer.json() as { version: number }).version, save: next };
    if (!linked(l.key)) return;
    known = save;
    if (!conflict && !stale) return;
  }
  throw new Error('save: the other devices were always faster');
}
/** `again`: a sync was asked for while one was under way, which may have been too late for what the player has just reached. */
let running: Promise<boolean> | null = null, again = false, arrived: () => void;
/** Resolves once this device knows what the others have done, or has no others. Without a connection that can be never. */
export const levelled = new Promise<void>((done) => { arrived = done; });
/** Brings this device and the server level. Never fails: returns whether it has worked, and the options show how it went. */
export function sync(): Promise<boolean> {
  again = true;
  return running ??= (async () => {
    let fine = true;
    while (again) {
      again = false;
      fine = await attempt();
    }
    running = null;
    return fine;
  })();
}
async function attempt() {
  if (!link || !linked()) {
    arrived();
    return true;
  }
  const l = link;
  try {
    await level(l);
    arrived();
    if (link?.key === l.key) say('Synced.');
    return true;
  } catch (e) {
    if (link?.key !== l.key) return true;
    if (e instanceof RangeError) { // From `seal`. What the others have is here by now, and nothing is asked of the server before something changes.
      arrived();
      say('This link is full: too many devices have joined it. To sync again, delete it and create a new one. Your progress is still on this device.');
      return false;
    }
    stale = true;
    if (e instanceof Refused && e.status === 410) {
      forget();
      arrived();
      say('The sync link was deleted, or not used for a year. Your progress is still on this device.');
    } else say(problem(e, 'Not synced yet. Your progress is on this device, and the next try is in a minute.'));
    return false;
  }
}
const problem = (e: unknown, other: string) => (e instanceof Refused && e.status === 429 ? 'Too many players are syncing today. Please try again tomorrow.' : other);

/* ---------- In the options ---------- */

const status = $('sync-status');
const say = (text: string) => { status.textContent = text; };
function show() {
  $('sync-off').hidden = !!link;
  $('sync-linked').hidden = !link;
  $('sync-paste').hidden = !!link || !installed;
  $('sync-ways').hidden = false;
  $('sync-sure').hidden = true;
  for (const id of ['reset-synced', 'erase-synced', 'move-synced', 'back-synced']) $(id).hidden = !link;
  showBackup();
}
function showBackup(asking = false) {
  const backup = readBackup();
  $('sync-backup').hidden = !backup;
  $('sync-back').hidden = asking;
  $('sync-back-sure').hidden = !asking;
  if (!backup) return;
  const { day, save } = backup, sum = (ram: number, upgrades: number, done: number) => `RAM ${gb(ram)}, upgrades ${upgrades}, achievements ${done}`;
  $('sync-back').textContent = `Go back to ${day}`;
  $('sync-back-text').textContent = `Go back to the progress this device had on ${day} (${sum(total(save.devices)[0], upgradesOf(save.owned).length, save.done.length)})? `
    + `It replaces what you have here now (${sum(progress.lifetime, progress.count, achievements.earned.length)})${link ? ', and this device stops syncing' : ''}.`;
}
function forget() {
  setLink(null);
  known = null;
  show();
}
/** Runs what a button does, which is not to be pressed again meanwhile. */
function button(id: string, press: () => unknown) {
  const b = $(id) as HTMLButtonElement;
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await press(); } finally { b.disabled = false; }
  });
}
button('sync-on', async () => {
  say('Creating the link…');
  try {
    const l: Link = { key: newKey(), device: newDevice(), era: FRESH_ERA, since: FRESH_ERA, others: {} };
    const k = await cached(l.key), save = collect(l);
    const { version } = await (await ask('PUT', { id: k.id, version: 0, data: await seal(k, save) })).json() as { version: number };
    setLink(l);
    known = { version, save };
    stale = false;
    show();
    say('The link is ready.');
  } catch (e) {
    say(problem(e, 'The link could not be created. Check the connection and try again.'));
  }
});
// An installed app has no address bar, and on iPhones links open in the browser, which has its own progress.
$('sync-paste').addEventListener('submit', (e) => {
  e.preventDefault();
  const field = $('sync-link') as HTMLInputElement, key = keyIn(/#.*/.exec(field.value.trim())?.[0] ?? '');
  if (!key) return say('This is not a sync link.');
  field.value = '';
  say('');
  void open(key);
});
button('sync-leave', async () => {
  say('Disconnecting…');
  // What was changed last is for the others too, such as leaving the World board. A server that does not answer keeps nobody from disconnecting.
  parting = true;
  const told = await Promise.race([sync(), new Promise<boolean>((done) => setTimeout(done, PATIENCE, false))]);
  parting = false;
  if (!link) return; // It was deleted on another device, and `sync` has said so.
  forget();
  say(told ? 'This device no longer syncs. The link still works on the others.' : 'This device no longer syncs. What you changed last could not be sent to the others, where the link still works.');
});
$('sync-delete').addEventListener('click', () => {
  $('sync-ways').hidden = true;
  $('sync-sure').hidden = false;
  $('sync-keep').focus();
});
$('sync-keep').addEventListener('click', show);
button('sync-erase', async () => {
  try {
    await ask('DELETE', { id: (await cached(link!.key)).id });
    forget();
    say('The link is deleted. Your progress is still on your devices.');
  } catch (e) {
    say(problem(e, 'The link could not be deleted. Check the connection and try again.'));
  }
});
$('sync-back').addEventListener('click', () => {
  showBackup(true);
  $('sync-back-sure').scrollIntoView({ block: 'nearest' });
  $('sync-back-no').focus();
});
$('sync-back-no').addEventListener('click', () => showBackup());
$('sync-back-yes').addEventListener('click', () => {
  const backup = readBackup();
  if (!backup) return show();
  forget(); // First, or the next sync would replace it again.
  put(backup.save, true, 0);
  try { localStorage.removeItem(BACKUP); } catch { /* storage may be blocked */ }
  show();
  shell.changed();
  say(`This device is back at its progress of ${backup.day}, and does not sync.`);
});
export const synced = () => !!link;
/** Erases the save on the server, if there is one; returns whether that worked. */
export async function eraseLink() {
  if (!link) return true;
  try {
    await ask('DELETE', { id: (await cached(link.key)).id });
    forget();
    return true;
  } catch { return false; }
}
const address = () => linkTo(SITE_URL, link!.key);
// Only the share sheet of a phone hands the link to WhatsApp itself. Elsewhere it would have to go into a web address, so there it can only be copied.
const sheet = matchMedia('(pointer: coarse)').matches && !!navigator.share;
shareButtons($('sync-share'), () => 'My Wafer Games save, only for my own devices:', sheet ? async (text) => {
  await navigator.share({ text: `${text} ${address()}` }).catch(() => {}); // Closed by the player.
} : null, address);

/** To be called with `wipe`, before the page is reloaded: what is erased here is erased on all devices. */
export function startOver() {
  if (!link) return;
  const era = nextEra(Math.max(link.era, known?.save.era ?? 0)); // The player may just have left a node.
  setLink({ ...link, era, since: era, others: {} });
  link = null; // The page still has the erased progress in memory, and must not store it once more while it closes.
}

/* ---------- The hint on the menu ---------- */

const hint = $('sync-hint');
/** Tells returning players that there is a sync: never on the first visit, then on the first one of each day. A visit is the page being opened. */
function offerSync(opening: boolean) {
  const today = new Date().toDateString();
  try {
    // The day of the last hint, empty before the first one. Who played before there were hints has none, but something saved.
    const last = localStorage.getItem(HINTED);
    const returning = last !== null || [progress.lifetime, achievements.earned.length, ...Object.values(RECORDS).map(readNumber)].some(Boolean);
    hint.hidden = !returning || last === today || last === NEVER || opening || !!link || settings.hideTips;
    if (!hint.hidden) localStorage.setItem(HINTED, today);
    else if (last === null) localStorage.setItem(HINTED, '');
  } catch { hint.hidden = true; } // Without storage it would come back on every visit.
}
/** Once the player has answered it, or has gone on without. */
export function endHint() { hint.hidden = true; }
$('open-options').addEventListener('click', endHint);
$('sync-hint-close').addEventListener('click', endHint);
$('sync-hint-show').addEventListener('click', () => {
  $('open-options').click();
  $('sync-title').scrollIntoView({ block: 'center' });
  $('sync-on').focus({ preventScroll: true });
});

/* ---------- Opening a link ---------- */

const dialog = $('join') as HTMLDialogElement;
/** What the dialog asks about; null when there is only something to read. */
let offer: { key: string; version: number; save: Save } | null = null;

async function question(title: string, text: string, rows: [string, string, string][] = []) {
  await shell.ready; // It would show above the loading screen.
  hint.hidden = true;
  shell.pause();
  $('join-title').textContent = title;
  $('join-text').textContent = text;
  $('join-saves').replaceChildren(...rows.map((cells, i) => {
    const row = document.createElement('tr');
    row.append(...cells.map((text, j) => {
      const cell = document.createElement(i && j ? 'td' : 'th');
      cell.textContent = text;
      return cell;
    }));
    return row;
  }));
  $('join-saves').hidden = $('join-own').hidden = !rows.length;
  $('join-yes').hidden = !rows.length;
  $('join-no').textContent = rows.length ? 'Not now' : 'Close';
  if (!dialog.open) dialog.showModal();
  $('join-no').scrollIntoView({ block: 'nearest' }); // On a small phone, both buttons with the warning above them.
}
async function open(key: string) {
  if (link?.key === key) {
    stale = true;
    return sync();
  }
  try {
    const k = await keysOf(key), save = await read(await ask('POST', { id: k.id }), k);
    const s = save.save, joins = !!s.settings.board?.[0] && !settings.board;
    const row = (what: string, there: string | number, here: string | number): [string, string, string] => [what, String(there), String(here)];
    await question('Load this save?',
      `This device will sync with it. The best of both is kept, with the options and nickname from the link.${link ? ' The link it syncs with now is left.' : ''}${joins ? ` The link is on the World board, so this device joins it${boardChosen() ? ' again' : ''}. You can leave in the options.` : ''}`, [
      ['', 'In the link', 'Here'],
      row('Nickname', acceptName(s.settings.name?.[0]) || '–', settings.name || '–'),
      row('RAM earned', gb(total(s.devices)[0]), gb(progress.lifetime)),
      row('Upgrades', upgradesOf(s.owned).length, progress.count),
      row('Achievements', s.done.length, achievements.earned.length),
      row('Best score', s.score, readNumber(RECORDS.score)),
      row('Best throw', `${s.metres.toFixed(1)} m`, `${readNumber(RECORDS.metres).toFixed(1)} m`),
    ]);
    offer = { key, ...save };
  } catch (e) {
    offer = null;
    if (e instanceof Refused && e.status === 410) void question('No save here', 'This sync link was deleted, or not used for a year.');
    else void question('Not loaded', problem(e, 'The save could not be loaded. Check the connection and open the link again.'));
  }
}
$('join-yes').addEventListener('click', () => {
  if (!offer) return;
  const { key, version, save } = offer, { board } = settings;
  dialog.close();
  backUp();
  // Whoever is on the World board stays there, unless the link brings other lines or was left later.
  adoptSettings(save.settings.board?.[0] ? save.settings : { ...save.settings, board: settingsNow().board });
  carryOver(board);
  progress.join(nodeOf(save.owned), save.era);
  // What the others have is counted as theirs; only what this device has on top of it is added.
  setLink({ key, device: newDevice(), era: save.era, since: save.since, others: save.devices });
  known = { version, save };
  stale = false;
  takeOver();
  shell.changed();
  show();
  void sync();
});
$('join-no').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => { if (!dialog.open) offer = null; }); // The event comes a frame later, when another link may have been opened.
dialog.addEventListener('keydown', (e) => e.stopPropagation()); // Escape closes the dialog, and must not open the menu too.

/** Returns whether the address is a link. */
function openAddress() {
  const key = keyIn(location.hash);
  if (!key) return false;
  history.replaceState(null, '', location.pathname + location.search); // So that the secret does not stay in the address bar.
  void open(key);
  return true;
}

export function startSync(s: Shell) {
  shell = s;
  whenChosen(() => void sync());
  show();
  const opening = openAddress();
  offerSync(opening);
  addEventListener('hashchange', openAddress);
  addEventListener('storage', (e) => { if (e.key === KEY) linked(); }); // Shows what another tab has done with it.
  if (link || !opening) void sync(); // Otherwise the player may be about to join others.
  setInterval(() => { if (!document.hidden) void sync(); }, EVERY);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - loadedAt > EVERY) stale = true; // Another device may have been used meanwhile.
    void sync();
  });
}
