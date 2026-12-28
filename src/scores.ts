import { achievements, award, element } from './achievements';
import { NIGHT, NODES, SHRINK_FROM } from './balance';
import { gb, nodes, nodesKnown, progress } from './progress';
import { byNight, type MarkRow, nodeAndCount, type NightRow, type RunRow, type Save, TOP, withNode } from './save';
import { settings } from './settings';
import { $ } from './dom';
import { keep, look, readNumber, SAVED } from './storage';
import { clockText } from './world';

/* What the player has reached: every finished run of Zombie attack, the longest Night Shifts, the best throws and the best streaks; and the dialog that lists them. */

const KEY = SAVED.scores.name, NIGHTS = SAVED.nights.name;

/** at: when it was, in ms since 1970, and different for each; 0 for a best that was reached before there was a list. upgrades: how many nodes were unlocked, with the technology node; see `withNode`. */
export type Run = { at: number; score: number; wave: number; kills: number; ram: number; upgrades: number };
type Mark = { at: number; value: number };

/** Runs are all kept, whatever their score; of the others only the best. */
let runs: Run[] = [];
let throws: Mark[] = [];
let streaks: Mark[] = [];
/** All fields as they were read. A later version may have saved more in another tab, and that stays. */
let rest = {};

const RUN = ['at', 'score', 'wave', 'kills', 'ram', 'upgrades'] as const, MARK = ['at', 'value'] as const;
/** Those entries of a saved list that have all their numbers. */
const valid = <T>(list: unknown, fields: readonly (keyof T)[]) =>
  (Array.isArray(list) ? list : []).filter((e): e is T => !!e && fields.every((f) => Number.isFinite(e[f]) && e[f] >= 0));
const top = (list: Mark[]) => list.sort((a, b) => b.value - a.value).slice(0, TOP);

/** The best of each mode is saved apart from the lists, and may be from before them, or from a device with an older version. So whoever sets a best must add it here first, or another tab may take it for such a one. */
function addEarlier() {
  const missing = (key: string, listed: number[]) => (readNumber(key) > Math.max(0, ...listed) ? readNumber(key) : 0);
  const score = missing(SAVED.score.name, runs.map((r) => r.score));
  if (score) runs = [{ at: 0, score, wave: 0, kills: 0, ram: 0, upgrades: 0 }, ...runs.filter((r) => r.at)];
  const add = (key: string, list: Mark[]) => {
    const value = missing(key, list.map((m) => m.value));
    return value ? top([...list.filter((m) => m.at), { at: 0, value }]) : list;
  };
  throws = add(SAVED.metres.name, throws);
  streaks = add(SAVED.streak.name, streaks);
}
/** Another tab may have added some, so this comes before each use and each change. */
const load = () => look(KEY, (saved) => {
  rest = saved;
  runs = valid<Run>(saved.runs, RUN);
  throws = top(valid<Mark>(saved.throws, MARK));
  streaks = top(valid<Mark>(saved.streaks, MARK));
  addEarlier();
});
/** The longest Night Shifts, the best first. */
let nights: NightRow[] = [];
let nightRest = {};
const loadNights = () => look(NIGHTS, (saved) => {
  nightRest = saved;
  nights = (Array.isArray(saved.nights) ? saved.nights : []).filter((r): r is NightRow => Array.isArray(r) && r.length === 3 && r.every((n) => Number.isFinite(n) && n >= 0)).sort(byNight).slice(0, TOP);
});
const saveNights = () => keep(NIGHTS, { ...nightRest, nights });
const save = () => keep(KEY, { ...rest, runs, throws, streaks });
load();
loadNights();

let last = 0;
/** The time, but never the same one twice. */
const now = () => (last = Math.max(Date.now(), last + 1));

/** Nothing is added while cheating. */
export const scores = {
  /** node: the one on which the run began. */
  addRun({ node, ...run }: Omit<Run, 'at'> & { node: number }) {
    if (progress.cheating) return;
    load();
    runs.push({ at: now(), ...run, upgrades: withNode('run', node, run.upgrades) });
    save();
    progress.reach(run.wave);
  },
  addNight(seconds: number, kills: number, node: number) {
    if (seconds <= 0 || progress.cheating) return;
    loadNights();
    nights = [...nights, [now(), seconds, withNode('night', node, kills)] as NightRow].sort(byNight).slice(0, TOP);
    saveNights();
  },
  /** Seconds of the longest one. */
  get bestNight() { loadNights(); return nights[0]?.[1] ?? 0; },
  addThrow(metres: number) {
    if (metres <= 0 || progress.cheating) return;
    load();
    throws = top([...throws, { at: now(), value: metres }]);
    save();
  },
  /** Saved while it grows, so that closing the page loses nothing: pass what the last call returned for the same streak. */
  keepStreak(value: number, streak: Mark | null) {
    if (progress.cheating) return null;
    load();
    const mark = { at: streak?.at ?? now(), value };
    streaks = top([...streaks.filter((s) => s.at !== mark.at), mark]);
    save();
    return mark;
  },
  /** The last wave that any finished run got to. */
  get deepest() { load(); return Math.max(0, ...runs.map((r) => r.wave)); },
  /** All of it for the sync, which picks what goes along. */
  get rows(): Pick<Save, 'runs' | 'throws' | 'streaks' | 'nights'> {
    load();
    loadNights();
    const marks = (list: Mark[]) => list.map((m): MarkRow => [m.at, m.value]);
    return { runs: runs.map((r): RunRow => [r.at, r.score, r.wave, r.kills, r.ram, r.upgrades]), throws: marks(throws), streaks: marks(streaks), nights };
  },
  /** Adds what other devices have; `afresh` when the player has started over on one of them. */
  adopt(from: Pick<Save, 'runs' | 'throws' | 'streaks' | 'nights'>, afresh: boolean) {
    load();
    loadNights();
    nights = from.nights ?? [];
    saveNights();
    // Those in the save win, as they are the better ones of two with the same time.
    const known = new Set(from.runs.map(([at]) => at));
    runs = [...(afresh ? [] : runs.filter((r) => !known.has(r.at))), ...from.runs.map(([at, score, wave, kills, ram, upgrades]) => ({ at, score, wave, kills, ram, upgrades }))].sort((a, b) => a.at - b.at);
    const marks = (rows: MarkRow[]) => rows.map(([at, value]) => ({ at, value }));
    throws = marks(from.throws);
    streaks = marks(from.streaks);
    addEarlier();
    save();
    openNight();
    breakThrough();
    progress.reachBefore(scores.deepest);
  },
};

/** Whoever has got past the first boss before there was an achievement for it, or on a device with a version that does not know it, gets it now. */
const openNight = () => { if (scores.deepest > NIGHT.opens) award('owner', true); };
openNight();
/** The list says of each run how many upgrades there were, so this counts for runs from before the achievement too. */
const breakThrough = () => {
  if (runs.some((r) => r.wave > SHRINK_FROM && nodeAndCount('run', r.upgrades).count < nodes.length)) award('breakthrough', true);
};
breakThrough();
progress.reachBefore(scores.deepest);
/** Whether the Night Shift can be chosen. */
export const nightOpen = () => progress.unlocked || settings.night || achievements.earned.includes('owner');

/* ---------- Dialog ---------- */

const when = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }), clock = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short' });
const day = (at: number) => (at ? when.format(at) : 'Earlier');

/** The node of a result, on the World board and in the player's own lists. It has the colour that the upgrades have there. */
export function chip(node: number) {
  const c = element('span', NODES[node].name, 'node');
  c.dataset.node = String(node);
  return c;
}
/** For the player's own lists: nothing for those who do not know of nodes yet, or of a node that only a later version knows. */
const chips = (node: number) => (nodesKnown() && NODES[node] ? [chip(node)] : []);
type Cell = string | (string | Node)[];

function table(label: string, head: string[], rows: Cell[][]) {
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
    tr.append(...cells.map((c) => {
      const td = element('td');
      td.append(...(Array.isArray(c) ? c : [c]));
      return td;
    }));
    return tr;
  }));
  t.append(thead, body);
  return t;
}
function section(title: string, head: string[], rows: Cell[][], empty: string) {
  return [element('h2', title), rows.length ? table(title, ['#', ...head], rows.map((r, i) => [String(i + 1), ...r])) : element('p', empty)];
}
const runNode = (r: Run) => nodeAndCount('run', r.upgrades).node;
/** A score counts more on a later node, so the best of each is listed, once there is more than the first. */
function bestPerNode() {
  if (!nodesKnown() || !runs.some((r) => runNode(r))) return [];
  const rows = NODES.flatMap((_, node) => {
    const best = runs.filter((r) => runNode(r) === node && r.score > 0).sort((a, b) => b.score - a.score)[0];
    return best ? [[chips(node), String(best.score), best.wave ? String(best.wave) : '–']] : [];
  });
  return [element('h2', 'Best on each node'), table('Best on each node', ['Node', 'Score', 'Wave'], rows)];
}
function drawBest() {
  const best = runs.filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, TOP);
  $('scores-best').replaceChildren(
    ...section('Zombie attack', ['Score', 'Wave', 'Date'], best.map((r) => [[...chips(runNode(r)), String(r.score)], r.wave ? String(r.wave) : '–', day(r.at)]), 'No finished run yet.'),
    ...bestPerNode(),
    ...(nights.length || nightOpen() ? section('Night Shift', ['Time', 'Bonked', 'Date'], nights.map(([at, seconds, packed]) => {
      const { node, count } = nodeAndCount('night', packed);
      return [[...chips(node), clockText(seconds)], String(count), day(at)];
    }), 'No finished Night Shift yet.') : []),
    ...section('Olympics', ['Distance', 'Date'], throws.map((m) => [`${m.value.toFixed(1)} m`, day(m.at)]), 'No throw yet.'),
    ...section('Practice', ['Hits in a row', 'Date'], streaks.map((m) => [String(m.value), day(m.at)]), 'No streak yet.'),
  );
}
function drawRuns() {
  const finished = runs.filter((r) => r.at).reverse();
  $('scores-runs').replaceChildren(...(finished.length ? [
    element('p', `${finished.length} finished ${finished.length === 1 ? 'run' : 'runs'}, newest first`),
    table('Finished zombie runs', ['Date', 'Wave', 'Bonked', 'RAM', 'Score'], finished.map((r) => [`${when.format(r.at)}\n${clock.format(r.at)}`, // Two lines on phones; elsewhere the line break shows as a space.
      String(r.wave), String(r.kills), gb(r.ram), [...chips(runNode(r)), String(r.score)]])),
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
export function openScores(tab = tabs[0]) {
  load();
  loadNights();
  drawBest();
  drawRuns();
  dialog.showModal();
  tab.click();
}
$('open-scores').addEventListener('click', () => openScores());
$('scores-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // The backdrop.
dialog.addEventListener('keydown', (e) => e.stopPropagation()); // Escape closes the dialog, and must not open the menu too.
