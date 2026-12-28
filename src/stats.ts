import { BADGES } from './badges';
import { TRACKS } from './balance';
import { type Series, drawChart, drawGrid, forget } from './charts';
import { STATS_KEY } from './diagnostics';
import { abilitiesOf, change, clockOf, daysOf, ENOUGH, feltOf, insights, loadOf, LOADS, loadsOf, NODE_NAMES, percent, type Row, type Stats, wavesOf, WEEKDAYS, weekOf } from './insights';
import { nodes } from './progress';
import { type BoardMode, BOARDS, clockText } from './world';

/* The owner's page with the play statistics, at /stats. The numbers come from functions/api/diagnostics.ts, which asks for the key.
   Texts from there may have been sent by anyone, so they only ever go into textContent. */

const $ = (id: string) => document.getElementById(id)!;
const login = $('login'), key = $('key') as HTMLInputElement, days = $('days') as HTMLSelectElement, message = $('message'), stats = $('stats');

const whole = (n: number | null) => Math.round(n ?? 0).toLocaleString('en');
const span = (s: number | null) => (!s ? '0 min' : s < 5400 ? `${(s / 60).toFixed(1)} min` : `${(s / 3600).toFixed(1)} h`);
const secs = (s: number | null) => (s === null ? '–' : `${s.toFixed(1)} s`);
const share = (n: number, of: number) => `${percent(n, of)}%`;
const MODES: Record<string, string> = { defense: 'Zombie attack', olympics: 'Olympics', practice: 'Practice' };
/** The key of each type of wafer in the counts, and its name in the game. */
const WAFERS: Record<string, string> = { silicon: 'Silicon', explosive: 'GaN', ricochet: 'AlTiC', sic: 'SiC', taiko: 'TAIKO', thrown: 'Dummy (Practice)' };
const WEAPONS = ['laser', 'xray', 'litho', 'cryo', 'killall', 'emo', 'lock'] as const, SPECIAL = ['explosive', 'ricochet', 'sic', 'taiko'] as const;
const WAYS: Record<string, string> = { whatsapp: 'WhatsApp', link: 'Copy link', picture: 'Save image' };

function element(tag: string, text = '') {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
}
type Line = [name: string, value: number, text: string];
/** Each line is a name, its value for the bar, and what to write next to it. With a chart they are its table, folded away. */
function section(title: string, about: string, lines: Line[], chart?: () => HTMLElement, wide = false) {
  const box = element('section'), rows = element('div'), table = element('table'), most = Math.max(...lines.map((l) => l[1]));
  rows.className = 'rows';
  for (const [name, value, text] of lines) {
    const tr = element('tr'), th = element('th', name), bar = element('i');
    th.setAttribute('scope', 'row');
    bar.style.width = `${most > 0 ? (value / most) * 100 : 0}%`;
    th.append(bar);
    tr.append(th, element('td', text));
    table.append(tr);
  }
  rows.append(lines.length ? table : element('p', 'Nothing yet'));
  box.append(element('h3', title), element('p', about));
  if (chart && lines.length) {
    const fold = element('details');
    fold.append(element('summary', 'Table'), rows);
    box.append(chart(), fold);
  } else box.append(rows);
  if (wide) box.className = 'wide';
  return box;
}
/** The runs of each node next to each other, one node in a line. */
function nodeTable(found: Row[]) {
  const box = element('section'), rows = element('div'), table = element('table');
  const line = (cells: string[], head: boolean) => {
    const tr = element('tr');
    tr.append(...cells.map((text, i) => element(head || !i ? 'th' : 'td', text)));
    return tr;
  };
  table.append(line(['Node', 'Players', 'Runs', 'Average wave', 'Best wave', 'Median length', 'Best score'], true),
    ...found.map((n) => line([NODE_NAMES[n.node] ?? String(n.node), whole(n.players), whole(n.runs), Number(n.wave ?? 0).toFixed(1), whole(n.best), span(n.seconds), whole(n.score)], false)));
  table.className = 'nodes';
  rows.className = 'rows';
  rows.append(table);
  box.className = 'full';
  box.append(element('h3', 'Technology nodes'), element('p', 'Every finished run of the period by its node, also of those who went back to 28 nm. Scores count twice on 14 nm. Where it is too hard, and Time and progression, count only 28 nm the first time through'), rows);
  return box;
}
const BLUE = '--one', ORANGE = '--two', GREEN = '--three';
const MODE_COLORS: Record<string, string> = { defense: BLUE, olympics: ORANGE, practice: GREEN };
/** The groups of the function are named by where they begin; each ends at the next. */
const groups = (starts: number[], unit = '') => starts.map((from, i) => (i === starts.length - 1 ? `${from}+${unit}` : from === 0 ? `Under ${starts[1]}${unit}` : starts[i + 1] - from === 1 ? `${from}${unit}` : `${from}–${starts[i + 1] - 1}${unit}`));
const LENGTHS = [0, 1, 2, 3, 5, 10, 15, 20, 30], MINUTES = [0, 1, 5, 15, 30, 60, 180], FPS = [0, 20, 30, 45, 55], UPGRADES = [0, 1, 5, 10, 20, 30, 40, 60, 80];
const date = (day: string) => new Date(`${day}T00:00Z`).toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function draw(s: Stats, period: number) {
  const total = s.totals[0], runs = s.runs[0], lots = s.lots[0], nights = s.nights?.[0], practice = s.practice[0], counts = s.counts[0], progress = s.progress[0], before = s.before[0], funnel = s.funnel[0], retention = s.retention[0];
  const wafers = Object.entries(WAFERS).map(([key, name]) => ({ name, n: Number({ ...counts, ...practice }[key] ?? 0) }));
  const tossed = wafers.reduce((sum, w) => sum + w.n, 0), seconds = s.modes.reduce((sum, m) => sum + m.seconds, 0);
  // An answer that the server kept from before an update has no loads.
  const loads = s.loads ?? [], loaded = loadsOf(loads, 'mouse', 'touch');
  const shift = -new Date().getTimezoneOffset() / 60;
  const tiles = element('dl');
  const than = (now: number, key: string) => change(now, before[key], before, period);
  for (const [name, text, by = ''] of [
    ['Players', whole(total.players), than(total.players, 'players')], ['New players', whole(total.fresh), than(total.fresh, 'fresh')], ['Came back another day', whole(total.returned)],
    ['Visits', whole(total.visits), than(total.visits, 'visits')], ['Time played', span(seconds), than(seconds, 'seconds')], ['Time per player', span(total.players ? seconds / total.players : 0)],
    ['Typical load', secs(loadOf(loaded, 0.5))], ['Best score since the fresh start', whole(total.score)], ['Best throw', `${(total.metres ?? 0).toFixed(1)} m`], ['Best streak', whole(total.streak)],
    ['Wafers tossed', whole(tossed)], ['Zombies bonked', whole(counts.bonked)], ['Workers hit', whole(counts.injured)],
  ]) {
    const div = element('div');
    div.append(element('dt', name), element('dd', text));
    if (by) div.append(element('small', `${by} on the period before`));
    tiles.append(div);
  }
  /** All of a list, with those nobody has. */
  const reached = (list: { id: string; name: string }[], got: Row[]) => list
    .map(({ id, name }) => ({ name, n: Number(got.find((g) => g.id === id)?.players ?? 0) }))
    .sort((a, b) => b.n - a.n).map(({ name, n }): Line => [name, n, `${whole(n)} · ${share(n, total.players)}`]);
  /** Upgrades that improve the same thing are told apart by the number in their id. */
  const upgrades = nodes.map((n) => ({ id: n.id, name: `${TRACKS[n.track].name} (${n.id})` }));
  /** How long it took to get to each wave, or number of upgrades, that anyone has reached. */
  const milestones = (key: string, name: (n: string) => string) => Object.keys(progress).filter((k) => new RegExp(`^${key}\\d+$`).test(k) && progress[`${k}_players`])
    .map((k): Line => [name(k.slice(key.length)), progress[k], `${span(progress[k])} · ${whole(progress[`${k}_players`])}`]);

  const daily = daysOf(s.days, period, before.began, before.now), dates = daily.map((d) => date(d.day));
  const perDay = (about: string, series: Series[], text: (n: number) => string, time = false) => () => drawChart({ kind: 'stacked', about, labels: dates, names: daily.map((d) => d.day), series, text, time });
  /** Players in groups, by a column of habits. */
  const grouped = (key: string, starts: number[], touch?: number) => starts.map((from) => s.habits.filter((h) => h[key] === from && (touch === undefined || h.touch === touch)).reduce((sum, h) => sum + h.players, 0));
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  const bars = (about: string, labels: string[], values: number[], name: string, more?: (i: number) => string) => () => drawChart({ kind: 'stacked', about, labels, series: [{ name, color: BLUE, values }], text: whole, more });

  const waves = wavesOf(s.waves), known = waves.filter((w) => w.reached >= ENOUGH);
  const abilities = abilitiesOf(s, [...WEAPONS.map((id) => ({ id, name: TRACKS[id].name })), ...SPECIAL.map((id) => ({ id, name: `${WAFERS[id]} wafer` }))]);
  const felt = feltOf(s.after), tries = s.attempts.filter((r) => r.players >= ENOUGH), spread = s.spread[0];
  const later = Object.keys(retention).filter((k) => /^of\d+$/.test(k) && retention[k]).map((k) => ({ day: Number(k.slice(2)), of: retention[k], there: retention[`day${k.slice(2)}`] }));
  const steps: [string, number][] = [['Opened the game', funnel.visited], ['Started a mode', funnel.played], ['Tried the zombies', funnel.attacked], ['Finished a run', funnel.runs1], ['Finished 3 runs', funnel.runs3], ['Finished 10 runs', funnel.runs10]];
  const lengths = groups(LENGTHS, ' min'), minutes = groups(MINUTES, ' min'), played = grouped('minutes', MINUTES);
  const mouse = grouped('fps', FPS, 0), touch = grouped('fps', FPS, 1), rates = groups(FPS);
  const kinds: [string, number[]][] = [['All', loaded], ['Mouse', loadsOf(loads, 'mouse')], ['Touch', loadsOf(loads, 'touch')]], [, [, byMouse], [, byTouch]] = kinds;
  const waits = LOADS.map((from, i) => (i === 0 ? `Under ${LOADS[1]}` : i === LOADS.length - 1 ? `${from}+` : `${from}–${LOADS[i + 1]}`)), SLOW = LOADS.indexOf(10);
  /** A day with only a few visits says nothing about the loading time. */
  const loadDays = daily.map((d) => loadsOf(loads.filter((l) => l.day === d.day), 'mouse', 'touch')).map((counts) => ({ n: sum(counts), half: sum(counts) < ENOUGH ? null : loadOf(counts, 0.5), most: sum(counts) < ENOUGH ? null : loadOf(counts, 0.9) }));
  const power = UPGRADES.map((from) => s.power.find((p) => p.upgrades === from)), owned = ['No', ...groups(UPGRADES).slice(1)];
  const week = weekOf(s.hours, shift);
  const throws = s.throws.length ? Array.from({ length: s.throws[s.throws.length - 1].metres / 5 + 1 }, (_, i) => Number(s.throws.find((t) => t.metres === i * 5)?.lots ?? 0)) : [];

  // Missing while every run is on 28 nm.
  const perNode = s.nodes ?? [];
  const notes = element('ul'), found = insights(s, shift, abilities), worth = element('section');
  notes.append(...(found.length ? found : ['Not enough has been played in this period to tell.']).map((text) => element('li', text)));
  worth.className = 'full';
  worth.append(element('h3', 'What stands out'), notes);

  forget(stats);
  stats.replaceChildren(tiles, worth,
    // This group and the upgrades count only what was played since the fresh start; see SINCE in the function.
    element('h2', 'Zombie attack since the fresh start'),
    ...(perNode.length ? [nodeTable(perNode)] : []),
    element('h3', 'Where it is too hard'),
    section('Where runs end', `${whole(runs.runs)} runs, on average ${span(runs.seconds)} and ${whole(runs.kills)} zombies. In the table: runs that ended there, and their average time`, s.waves.map((w) => [`Wave ${w.wave}`, w.runs, `${whole(w.runs)} · ${span(w.seconds)}`]),
      () => drawChart({ kind: 'stacked', about: 'Runs that ended in each wave', labels: waves.map((w) => String(w.wave)), names: waves.map((w) => `Wave ${w.wave}`), series: [{ name: 'runs ended', color: BLUE, values: waves.map((w) => w.ended) }], text: whole, more: (i) => `${share(waves[i].reached, waves[0].reached)} of all runs got there` })),
    section('How hard each wave is', `Of the runs that got there, how many ended there. Only waves that at least ${ENOUGH} runs reached`, known.map((w) => [`Wave ${w.wave}${w.boss ? ' (boss)' : ''}`, w.ended / w.reached, `${share(w.ended, w.reached)} · ${whole(w.ended)} of ${whole(w.reached)}`]),
      () => drawChart({ kind: 'stacked', about: 'Share of runs that end in each wave they reach', labels: known.map((w) => String(w.wave)), names: known.map((w) => `Wave ${w.wave}`),
        series: [{ name: 'Ordinary wave', color: BLUE, values: known.map((w) => (w.boss ? null : percent(w.ended, w.reached))) }, { name: 'Boss fight', color: ORANGE, values: known.map((w) => (w.boss ? percent(w.ended, w.reached) : null)) }], text: (n) => `${n}%`, more: (i) => `${whole(known[i].ended)} of ${whole(known[i].reached)} runs` }), true),
    section('How hard it feels', `What players did after losing in each wave: a sign of whether it felt fair. Only runs more than a day old, and waves with at least ${ENOUGH}`, felt.map((r) => [`Wave ${r.wave}`, r.stopped / r.runs, `${share(r.again, r.runs)} again · ${share(r.stopped, r.runs)} stopped · ${whole(r.runs)}`]),
      () => drawChart({ kind: 'stacked', about: 'What players did after losing in each wave', labels: felt.map((r) => String(r.wave)), names: felt.map((r) => `Lost in wave ${r.wave}`), top: 100, total: false,
        series: [{ name: 'Tried again within 5 min', color: BLUE, values: felt.map((r) => (r.again / r.runs) * 100) }, { name: 'Within a day', color: GREEN, values: felt.map((r) => ((r.runs - r.again - r.stopped) / r.runs) * 100) }, { name: 'Not within a day', color: ORANGE, values: felt.map((r) => (r.stopped / r.runs) * 100) }],
        text: (n) => `${Math.round(n)}%`, more: (i) => `${whole(felt[i].runs)} runs` }), true),

    section('Runs still going', 'Share of all runs that got to each wave', waves.map((w) => [`Wave ${w.wave}`, w.reached, `${share(w.reached, waves[0].reached)} · ${whole(w.reached)}`]),
      () => drawChart({ kind: 'line', about: 'Share of all runs that got to each wave', labels: waves.map((w) => String(w.wave)), names: waves.map((w) => `Wave ${w.wave}`), series: [{ name: 'got there', color: BLUE, values: waves.map((w) => percent(w.reached, waves[0].reached)) }], text: (n) => `${n}%`, top: 100, more: (i) => `${whole(waves[i].reached)} runs` })),
    element('h3', 'Time and progression'),
    section('Length of a run', !runs.runs ? 'Finished runs' : `Half of the runs take less than ${span(spread.under50)}, one in ten less than ${span(spread.under10)}, and one in ten more than ${span(spread.under90)}. Without pauses, in minutes`, s.lengths.map((l) => [lengths[LENGTHS.indexOf(l.minutes)], l.runs, `${whole(l.runs)} · ${share(l.runs, runs.runs)}`]),
      bars('Finished runs by their length in minutes', groups(LENGTHS), LENGTHS.map((m) => Number(s.lengths.find((l) => l.minutes === m)?.runs ?? 0)), 'runs')),
    section('Time to each wave', 'Average length of the runs that ended there', waves.filter((w) => w.seconds !== null).map((w) => [`Wave ${w.wave}`, w.seconds!, `${span(w.seconds)} · ${whole(w.ended)} runs`]),
      () => drawChart({ kind: 'line', about: 'Average length of runs by the wave they ended in', labels: waves.map((w) => String(w.wave)), names: waves.map((w) => `Ended in wave ${w.wave}`), series: [{ name: 'on average', color: BLUE, values: waves.map((w) => w.seconds) }], text: span, time: true, more: (i) => `${whole(waves[i].ended)} runs` })),
    section('Progression curve', `The wave that players get to in their first run, their second, and so on. Only while at least ${ENOUGH} players got that far; those who stay may be the better ones`, tries.map((r) => [`Run ${r.run}`, r.wave, `Wave ${r.wave.toFixed(1)} · ${span(r.seconds)} · ${whole(r.players)}`]),
      () => drawChart({ kind: 'line', about: 'Average wave reached in each run of a player', labels: tries.map((r) => String(r.run)), names: tries.map((r) => `Run ${r.run}`), series: [{ name: 'average wave', color: BLUE, values: tries.map((r) => r.wave) }], text: (n) => String(Math.round(n * 10) / 10), more: (i) => `${span(tries[i].seconds)} long, ${whole(tries[i].players)} players` })),
    section('Runs that get further than ever', 'Share of players who beat their own best wave, by run. When it stays low, they are stuck', tries.slice(1).map((r) => [`Run ${r.run}`, r.better / r.players, `${share(r.better, r.players)} · ${whole(r.better)} of ${whole(r.players)}`]),
      () => drawChart({ kind: 'line', about: 'Share of players who beat their best wave in each run', labels: tries.slice(1).map((r) => String(r.run)), names: tries.slice(1).map((r) => `Run ${r.run}`), series: [{ name: 'got further', color: BLUE, values: tries.slice(1).map((r) => percent(r.better, r.players)) }], text: (n) => `${n}%`, top: 100, more: (i) => `${whole(tries[i + 1].better)} of ${whole(tries[i + 1].players)} players` })),
    section('What upgrades bring', 'The wave that runs reach on average, by the upgrades they began with', s.power.map((p) => [`${owned[UPGRADES.indexOf(p.upgrades)]} upgrades`, p.wave, `Wave ${Number(p.wave).toFixed(1)} · ${whole(p.runs)} runs`]),
      () => drawChart({ kind: 'stacked', about: 'Average wave reached by number of upgrades', labels: owned, names: owned.map((o) => `${o} upgrades`), series: [{ name: 'average wave', color: BLUE, values: power.map((p) => p?.wave ?? null) }], text: (n) => String(Math.round(n * 10) / 10), more: (i) => `${whole(power[i]?.runs ?? 0)} runs` })),
    section('Time to progress', 'Average time in finished runs until each was reached, and players who did', [...milestones('wave', (n) => `Wave ${n}`), ...milestones('upgrades', (n) => `${n} ${n === '1' ? 'upgrade' : 'upgrades'}`)]),

    // Missing in an answer that was kept from before there were nights.
    ...(nights?.nights ? [element('h3', 'Night Shift'),
      section('Length of a night', `${whole(nights.nights)} finished by ${whole(nights.players)} players, on average ${span(nights.seconds)} and ${whole(nights.kills)} zombies. The longest took ${span(nights.longest)}. They are not in the numbers above`, s.dawns.map((l) => [lengths[LENGTHS.indexOf(l.minutes)], l.runs, `${whole(l.runs)} · ${share(l.runs, nights.nights)}`]),
        bars('Finished nights by their length in minutes', groups(LENGTHS), LENGTHS.map((m) => Number(s.dawns.find((l) => l.minutes === m)?.runs ?? 0)), 'nights'))] : []),
    element('h3', 'Abilities and upgrades'),
    section('Abilities: who uses them', 'Of the players who own a weapon or special wafer, how many have used it', abilities.map((a) => [a.name, a.owners ? a.users / a.owners : 0, a.owners ? `${share(a.users, a.owners)} · ${whole(a.users)} of ${whole(a.owners)}` : 'nobody owns it'])),
    section('Abilities: how often', 'Times used, in unfinished runs too, and per player who used it', [...abilities].sort((a, b) => b.uses - a.uses).map((a) => [a.name, a.uses, `${whole(a.uses)}× · ${(a.users ? a.uses / a.users : 0).toFixed(1)} each`])),
    section('Upgrades', 'Players who have unlocked each', reached(upgrades, s.upgrades)),

    element('h2', 'Players'),
    section('Players per day', 'Days in UTC; today is not over', [...daily].reverse().map((d) => [d.day, d.players ?? 0, `${whole(d.players)} · ${whole(d.fresh)} new`]),
      perDay('Players per day, new and returning', [{ name: 'Returning', color: BLUE, values: daily.map((d) => (d.players ?? 0) - (d.fresh ?? 0)) }, { name: 'New', color: ORANGE, values: daily.map((d) => d.fresh ?? 0) }], whole), true),
    section('How far players get', 'Players who came in this period, and what share of the step before', steps.map(([name, n], i) => [name, n, i ? `${whole(n)} · ${share(n, steps[i - 1][1])}` : whole(n)])),
    section('Time played per day', 'By mode, days in UTC', [...daily].reverse().map((d) => [d.day, sum(Object.keys(MODES).map((m) => d[m] ?? 0)), Object.keys(MODES).map((m) => span(d[m])).join(' · ')]),
      perDay('Time played per day, by mode', Object.entries(MODES).map(([m, name]) => ({ name, color: MODE_COLORS[m], values: daily.map((d) => d[m] ?? 0) })), span, true), true),
    section('Who stays', 'New players who were there so many days after their first one, or later', later.map((l) => [`${l.day} ${l.day === 1 ? 'day' : 'days'}`, l.there / l.of, `${share(l.there, l.of)} · ${whole(l.there)} of ${whole(l.of)}`]),
      () => drawChart({ kind: 'line', about: 'Share of new players who are still there after so many days', labels: later.map((l) => String(l.day)), names: later.map((l) => `After ${l.day} ${l.day === 1 ? 'day' : 'days'}`), series: [{ name: 'still there', color: BLUE, values: later.map((l) => percent(l.there, l.of)) }], text: (n) => `${n}%`, top: 100, more: (i) => `${whole(later[i].there)} of ${whole(later[i].of)} players` })),
    section('When they play', 'Visits by weekday and hour, in your time', s.hours.length ? week.map((hours, d) => [WEEKDAYS[d], sum(hours), whole(sum(hours))]) : [],
      () => drawGrid('Visits by weekday and hour', WEEKDAYS, Array.from({ length: 24 }, (_, h) => clockOf(h)), week, (n) => `${whole(n)} ${n === 1 ? 'visit' : 'visits'}`)),
    section('Time per player', 'Players by the time they played in this period', sum(played) ? minutes.map((name, i) => [name, played[i], `${whole(played[i])} · ${share(played[i], sum(played))}`]) : [],
      bars('Players by the time they played', groups(MINUTES), played, 'players', (i) => `${share(played[i], sum(played))}, ${minutes[i]}`)),
    section('Modes', 'Players, times started, time played', s.modes.map((m) => [MODES[m.mode] ?? m.mode, m.players, `${whole(m.players)} · ${whole(m.plays)}× · ${span(m.seconds)}`])),
    section('Countries', 'Players', s.countries.map((c) => [c.country || 'Unknown', c.players, whole(c.players)])),

    element('h2', 'All modes'),
    section('Wafers tossed', 'By type, in all modes', wafers.map(({ name, n }) => [name, n, `${whole(n)} · ${share(n, tossed)}`])),
    section('Achievements', 'Players who have earned each', reached(BADGES.map((b) => ({ id: b.id, name: b.title })), s.badges)),
    section('Olympics: longest throws', 'Lots by their longest throw, in metres', throws.map((n, i) => [`${i * 5}–${i * 5 + 5} m`, n, whole(n)]),
      bars('Lots by their longest throw in metres', throws.map((_, i) => String(i * 5)), throws, 'lots', (i) => `${i * 5} to ${i * 5 + 5} m`)),
    section('Olympics and Practice', 'Totals and averages', [
      ['Olympics: lots finished', 0, whole(lots.lots)], ['Olympics: longest throw of a lot', 0, `${(lots.best ?? 0).toFixed(1)} m`], ['Olympics: injured in a lot', 0, (lots.injured ?? 0).toFixed(1)],
      ['Practice: throws', 0, whole(practice.thrown)], ['Practice: accuracy', 0, share(practice.closed ?? 0, practice.thrown ?? 0)],
    ]),
    section('Shares', 'Taps on a share button', s.shares.map((w) => [WAYS[w.way] ?? String(w.way), w.times, whole(w.times)])),

    element('h2', 'Technical'),
    section('Frames per second', 'Share of the players with each kind of device', sum([...mouse, ...touch]) ? rates.map((name, i) => [`${name} fps`, mouse[i] + touch[i], `${whole(mouse[i])} mouse · ${whole(touch[i])} touch`]) : [],
      () => drawChart({ kind: 'grouped', about: 'Players by frames per second, mouse and touch', labels: rates, names: rates.map((r) => `${r} fps`), series: [{ name: 'Mouse', color: BLUE, values: mouse.map((n) => percent(n, sum(mouse))) }, { name: 'Touch', color: ORANGE, values: touch.map((n) => percent(n, sum(touch))) }], text: (n) => `${n}%`, more: (i) => `${whole(mouse[i])} and ${whole(touch[i])} players` })),
    section('Devices', 'Players, frames per second, players below 30', s.devices.map((d) => [d.touch ? 'Touch' : 'Mouse', d.players, `${whole(d.players)} · ${d.fps === null ? '–' : whole(d.fps)} fps · ${whole(d.slow)} slow`])),
    element('h3', 'Loading time'),
    section('How long loading takes', `Share of the visits with each kind of device, by seconds until the game could be played. Measured in ${whole(sum(loaded))} of ${whole(total.visits)} visits; the others were out of sight meanwhile, or took over a minute`, sum(loaded) ? waits.map((name, i) => [`${name} s`, loaded[i], `${whole(byMouse[i])} mouse · ${whole(byTouch[i])} touch`]) : [],
      () => drawChart({ kind: 'grouped', about: 'Visits by loading time, mouse and touch', labels: waits, names: waits.map((w) => `${w} s`), series: [{ name: 'Mouse', color: BLUE, values: byMouse.map((n) => percent(n, sum(byMouse))) }, { name: 'Touch', color: ORANGE, values: byTouch.map((n) => percent(n, sum(byTouch))) }], text: (n) => `${n}%`, more: (i) => `${whole(byMouse[i])} and ${whole(byTouch[i])} visits` }), true),
    section('Typical and slow loads', 'About how long half of the visits took at most, and nine in ten; and how many took 10 s or longer', kinds.filter(([, counts]) => sum(counts)).map(([name, counts]) => [name, loadOf(counts, 0.5)!, `${secs(loadOf(counts, 0.5))} · ${secs(loadOf(counts, 0.9))} · ${share(sum(counts.slice(SLOW)), sum(counts))} slow`])),
    section('Loading time per day', `Days in UTC with at least ${ENOUGH} measured visits`, daily.map((d, i): Line => [d.day, loadDays[i].half ?? 0, `${secs(loadDays[i].half)} · ${secs(loadDays[i].most)} · ${whole(loadDays[i].n)}`]).filter((_, i) => loadDays[i].half !== null).reverse(),
      () => drawChart({ kind: 'line', about: 'Loading time per day, of half and of nine in ten visits', labels: dates, names: daily.map((d) => d.day), series: [{ name: 'Half take at most', color: BLUE, values: loadDays.map((l) => l.half) }, { name: 'Nine in ten take at most', color: ORANGE, values: loadDays.map((l) => l.most) }], text: (n) => `${Math.round(n * 10) / 10} s`, more: (i) => `${whole(loadDays[i].n)} visits` }), true),
    section('Errors', 'Players affected, times, last seen', s.errors.map((e) => [String(e.message), e.players, `${whole(e.players)} · ${whole(e.times)}× · ${new Date(e.last).toISOString().slice(0, 10)}`])),
  );
}

/** A result on the World board; see `RESULTS` in functions/api/moderate.ts. */
interface Result { mode: BoardMode; value: number; wave: number; node: number; ever: number; week: number; unproven: number; invalid: number }
const VALUE: Record<BoardMode, (n: number) => string> = { defense: whole, night: clockText, olympics: (n) => `${n.toFixed(1)} m` };
const onlyOld = $('world-old') as HTMLInputElement;
/** Shows only the players with a result from before the tickets, if that is chosen. */
function filterWorld() {
  for (const tr of $('world').querySelectorAll('tr')) tr.hidden = onlyOld.checked && !tr.dataset.old;
}
onlyOld.addEventListener('change', filterWorld);

/** The players on the World board, each with a button to hide it, and one for each result to strike it out. */
async function loadWorld(saved: string) {
  const headers = { Authorization: `Bearer ${saved}` }, say = (text: string) => { $('world-message').textContent = text; };
  /** A button that tells the server `what`, and says `done` once the new list is there. */
  const act = (text: string, label: string, what: object, done: string) => {
    const button = element('button', text) as HTMLButtonElement;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const answer = await fetch('api/moderate', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(what) });
        if (!answer.ok) throw new Error();
        say(done);
        await loadWorld(saved);
      } catch {
        say('That did not work. Please try again.');
        button.disabled = false;
      }
    });
    return button;
  };
  const resultOf = (p: Row, { mode, value, wave, node, ever, unproven, invalid }: Result) => {
    const div = element('div'), text = VALUE[mode](value);
    div.className = invalid ? 'out' : '';
    if (mode !== 'olympics') {
      const chip = element('b', NODE_NAMES[node] ?? String(node));
      chip.className = 'node';
      chip.dataset.node = String(node);
      div.append(chip);
    }
    div.append(element('span', text), act(invalid ? 'Restore' : 'Invalidate', `${invalid ? 'Restore' : 'Invalidate'} ${text} of ${p.name}`, { id: p.id, mode, value, wave, invalid: !invalid }, `${text} of ${p.name} is ${invalid ? 'on the board again' : 'off the board'}.`),
      ...[...(ever ? [] : ['This week']), ...(unproven ? ['Before tickets'] : []), ...(invalid ? ['Invalid'] : [])].map((mark) => element('small', mark)));
    return div;
  };
  const answer = await fetch('api/moderate', { headers });
  if (!answer.ok) throw new Error(`The World board answered ${answer.status}.`);
  const { players } = await answer.json() as { players: Row[] };
  $('world').hidden = false;
  $('world').querySelector('table')!.replaceChildren(...players.map((p) => {
    const tr = element('tr'), cell = element('td'), results: Result[] = p.results, action = p.hidden ? 'Show' : 'Hide';
    tr.className = p.hidden ? 'off' : '';
    if (results.some((r) => r.unproven)) tr.dataset.old = 'yes';
    cell.append(act(action, `${action} ${p.name}`, { id: p.id, hidden: !p.hidden }, `${p.name} is ${p.hidden ? 'shown again' : 'hidden'}.`));
    const who = element('th', `${p.name}${p.country ? ` (${p.country})` : ''}`);
    who.append(...(p.doubts ?? []).map((why: string) => element('small', why)));
    tr.append(who, ...BOARDS.map((mode) => {
      const mine = results.filter((r) => r.mode === mode), td = element('td', mine.length ? '' : '–');
      td.append(...mine.map((r) => resultOf(p, r)));
      return td;
    }), cell);
    return tr;
  }));
  filterWorld();
}
/** How much of the room for events is taken, and whether these are the numbers of an earlier look; see upkeep.ts and diagnostics.ts in functions/. */
function storageOf({ storage, before }: Stats) {
  if (!storage) return '';
  const [{ stored, most, kept }] = storage, full = Math.floor((stored / most) * 100);
  return ` ${kept ? `The page has been opened often today, so these are the numbers of ${new Date(before[0].now).toLocaleString('en')}. ` : ''}${full >= 100 ? 'The statistics are full: new events are refused until older ones are deleted.' : `The statistics are ${full}% full.${full >= 80 ? ' Once they are full, new events are refused.' : ''}`}`;
}
/** Counts the requests, so that a slow answer does not replace a newer one. */
let asked = 0;
async function load() {
  const saved = localStorage.getItem(STATS_KEY);
  login.hidden = !!saved;
  $('period').hidden = !saved;
  if (!saved) {
    $('world').hidden = true;
    return;
  }
  const mine = ++asked, period = Number(days.value);
  stats.classList.add('old');
  message.textContent = 'Loading…';
  try {
    const answer = await fetch(`api/diagnostics?days=${period}`, { headers: { Authorization: `Bearer ${saved}` } });
    if (mine !== asked) return;
    if (answer.status === 401) {
      localStorage.removeItem(STATS_KEY);
      await load();
      message.textContent = 'That key is not right.';
      return;
    }
    if (answer.status === 503) throw new Error('The database or the key is not set up in Cloudflare Pages; see README.md.');
    if (answer.status === 429) throw new Error('The page has been opened too often today. Another period may still work.');
    if (!answer.ok) throw new Error(`The server answered ${answer.status}.`);
    const result = await answer.json();
    if (mine !== asked) return;
    draw(result, period);
    stats.classList.remove('old');
    void loadWorld(saved).catch((e) => { $('world').hidden = false; $('world-message').textContent = String(e.message); });
    message.textContent = `Games played in this browser are not counted while the key is saved in it.${storageOf(result)}`;
  } catch (e) {
    if (mine === asked) message.textContent = `The statistics could not be loaded. ${e instanceof Error ? e.message : ''}`;
  }
}
login.addEventListener('submit', (e) => {
  e.preventDefault();
  localStorage.setItem(STATS_KEY, key.value.trim());
  void load();
});
days.addEventListener('change', () => void load());
void load();
