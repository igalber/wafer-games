import { element } from './achievements';
import { gb, progress } from './progress';
import { type MarkRow, type RunRow, type Save, TOP } from './save';
import { $, readNumber } from './stage';
import { type BoardMode, type Entry, possible, weekOf } from './world';

/* What the player has reached: every finished run of Zombie attack, the best throws and the best streaks; and the dialog that lists them. */

const KEY = 'wafer-games.scores';

/** at: when it was, in ms since 1970, and different for each; 0 for a best that was reached before there was a list. upgrades: how many nodes were unlocked. */
export type Run = { at: number; score: number; wave: number; kills: number; ram: number; upgrades: number };
type Mark = { at: number; value: number };

/** Runs are all kept, whatever their score; of the others only the best. */
let runs: Run[] = [];
let throws: Mark[] = [];
let streaks: Mark[] = [];
/** The best throw of its week, for the World board: it may be too short for the list. */
let weekly: Mark | null = null;

const RUN = ['at', 'score', 'wave', 'kills', 'ram', 'upgrades'] as const, MARK = ['at', 'value'] as const;
/** Those entries of a saved list that have all their numbers. */
const valid = <T>(list: unknown, fields: readonly (keyof T)[]) =>
  (Array.isArray(list) ? list : []).filter((e): e is T => !!e && fields.every((f) => Number.isFinite(e[f]) && e[f] >= 0));
const top = (list: Mark[]) => list.sort((a, b) => b.value - a.value).slice(0, TOP);

/** The best of each mode is saved apart from the lists, and may be from before them, or from a device with an older version. */
function addEarlier() {
  const missing = (key: string, listed: number[]) => (readNumber(key) > Math.max(0, ...listed) ? readNumber(key) : 0);
  const score = missing('wafer-games.best-score', runs.map((r) => r.score));
  if (score) runs = [{ at: 0, score, wave: 0, kills: 0, ram: 0, upgrades: 0 }, ...runs.filter((r) => r.at)];
  const add = (key: string, list: Mark[]) => {
    const value = missing(key, list.map((m) => m.value));
    return value ? top([...list.filter((m) => m.at), { at: 0, value }]) : list;
  };
  throws = add('wafer-games.best', throws);
  streaks = add('wafer-games.best-streak', streaks);
}
function load() {
  let saved: Record<string, unknown> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* blocked or damaged storage: start afresh */ }
  runs = valid<Run>(saved.runs, RUN);
  throws = top(valid<Mark>(saved.throws, MARK));
  streaks = top(valid<Mark>(saved.streaks, MARK));
  weekly = valid<Mark>([saved.weekly], MARK)[0] ?? null;
  addEarlier();
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ runs, throws, streaks, weekly: weekly ?? undefined })); } catch { /* storage may be blocked */ }
}
load();

let last = 0;
/** The time, but never the same one twice. */
const now = () => (last = Math.max(Date.now(), last + 1));

/** Nothing is added while cheating. */
export const scores = {
  addRun(run: Omit<Run, 'at'>) {
    if (progress.cheating) return;
    runs.push({ at: now(), ...run });
    save();
  },
  addThrow(metres: number) {
    if (metres <= 0 || progress.cheating) return;
    const mark = { at: now(), value: metres };
    throws = top([...throws, mark]);
    if (!weekly || weekOf(weekly.at) !== weekOf(mark.at) || metres > weekly.value) weekly = mark;
    save();
  },
  /** Saved while it grows, so that closing the page loses nothing: pass what the last call returned for the same streak. */
  keepStreak(value: number, streak: Mark | null) {
    if (progress.cheating) return null;
    const mark = { at: streak?.at ?? now(), value };
    streaks = top([...streaks.filter((s) => s.at !== mark.at), mark]);
    save();
    return mark;
  },
  /** The best of all time and, if there is one, of this week, as the World board takes them. Bests from before the list have no wave, so only throws count from then. */
  forBoard(mode: BoardMode, week: number): { ever: Entry; now: Entry | null } | null {
    const all = (mode === 'defense' ? runs.filter((r) => r.at).map((r) => ({ at: r.at, entry: [r.score, r.wave, r.kills] }))
      : [...throws, ...(weekly ? [weekly] : [])].map((m) => ({ at: m.at, entry: [Math.round(m.value * 100) / 100] })))
      .filter((r) => possible(mode, r.entry)).sort((a, b) => b.entry[0] - a.entry[0]);
    return all.length ? { ever: all[0].entry, now: all.find((r) => weekOf(r.at) === week)?.entry ?? null } : null;
  },
  /** All of it for the sync, which picks what goes along. */
  get rows(): Pick<Save, 'runs' | 'throws' | 'streaks'> {
    const marks = (list: Mark[]) => list.map((m): MarkRow => [m.at, m.value]);
    return { runs: runs.map((r): RunRow => [r.at, r.score, r.wave, r.kills, r.ram, r.upgrades]), throws: marks(throws), streaks: marks(streaks) };
  },
  /** Adds what other devices have; `afresh` when the player has started over on one of them. */
  adopt(from: Pick<Save, 'runs' | 'throws' | 'streaks'>, afresh: boolean) {
    // Those in the save win, as they are the better ones of two with the same time.
    const known = new Set(from.runs.map(([at]) => at));
    runs = [...(afresh ? [] : runs.filter((r) => !known.has(r.at))), ...from.runs.map(([at, score, wave, kills, ram, upgrades]) => ({ at, score, wave, kills, ram, upgrades }))].sort((a, b) => a.at - b.at);
    const marks = (rows: MarkRow[]) => rows.map(([at, value]) => ({ at, value }));
    throws = marks(from.throws);
    streaks = marks(from.streaks);
    if (afresh) weekly = null;
    addEarlier();
    save();
  },
};

/* ---------- Dialog ---------- */

const when = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }), clock = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short' });
const day = (at: number) => (at ? when.format(at) : 'Earlier');

function table(label: string, head: string[], rows: string[][]) {
  const t = element('table'), top = element('tr'), body = element('tbody'), thead = element('thead');
  t.setAttribute('aria-label', label);
  for (const text of head) {
    const th = element('th', text);
    th.setAttribute('scope', 'col');
    top.append(th);
  }
  thead.append(top);
  body.append(...rows.map((cells) => {
    const tr = element('tr');
    tr.append(...cells.map((c) => element('td', c)));
    return tr;
  }));
  t.append(thead, body);
  return t;
}
function section(title: string, head: string[], rows: string[][], empty: string) {
  return [element('h2', title), rows.length ? table(title, ['#', ...head], rows.map((r, i) => [String(i + 1), ...r])) : element('p', empty)];
}
function drawBest() {
  const best = runs.filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, TOP);
  $('scores-best').replaceChildren(
    ...section('Zombie attack', ['Score', 'Wave', 'Date'], best.map((r) => [String(r.score), r.wave ? String(r.wave) : '–', day(r.at)]), 'No finished run yet.'),
    ...section('Olympics', ['Distance', 'Date'], throws.map((m) => [`${m.value.toFixed(1)} m`, day(m.at)]), 'No throw yet.'),
    ...section('Practice', ['Hits in a row', 'Date'], streaks.map((m) => [String(m.value), day(m.at)]), 'No streak yet.'),
  );
}
function drawRuns() {
  const finished = runs.filter((r) => r.at).reverse();
  $('scores-runs').replaceChildren(...(finished.length ? [
    element('p', `${finished.length} finished ${finished.length === 1 ? 'run' : 'runs'}, newest first`),
    table('Finished zombie runs', ['Date', 'Wave', 'Bonked', 'RAM', 'Score'], finished.map((r) => [`${when.format(r.at)}\n${clock.format(r.at)}`, // Two lines on phones; elsewhere the line break shows as a space.
      String(r.wave), String(r.kills), gb(r.ram), String(r.score)])),
  ] : [element('p', 'No finished run yet. A run is finished when a zombie reaches the robot.')]));
}

const dialog = $('scores') as HTMLDialogElement;
const tabs = [$('tab-best'), $('tab-runs'), $('tab-world')];
function show(tab: HTMLElement) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    $(t.getAttribute('aria-controls')!).hidden = !on;
  }
  dialog.scrollTop = 0;
}
for (const t of tabs) t.addEventListener('click', () => show(t));
$('open-scores').addEventListener('click', () => {
  drawBest();
  drawRuns();
  dialog.showModal();
  show(tabs[0]);
});
$('scores-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // The backdrop.
dialog.addEventListener('keydown', (e) => e.stopPropagation()); // Escape closes the dialog, and must not open the menu too.
