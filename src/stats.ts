import { BADGES } from './badges';
import { TRACKS } from './balance';
import { STATS_KEY } from './diagnostics';
import { nodes } from './progress';

/* The owner's page with the play statistics, at /stats. The numbers come from functions/api/diagnostics.ts, which asks for the key.
   Texts from there may have been sent by anyone, so they only ever go into textContent. */

type Row = Record<string, any>;
const $ = (id: string) => document.getElementById(id)!;
const login = $('login'), key = $('key') as HTMLInputElement, days = $('days') as HTMLSelectElement, message = $('message'), stats = $('stats');

const whole = (n: number | null) => Math.round(n ?? 0).toLocaleString('en');
const span = (s: number | null) => (!s ? '0 min' : s < 5400 ? `${(s / 60).toFixed(1)} min` : `${(s / 3600).toFixed(1)} h`);
const share = (n: number, of: number) => `${of ? Math.round((n / of) * 100) : 0}%`;
const MODES: Record<string, string> = { defense: 'Zombie attack', olympics: 'Olympics', practice: 'Practice' };
/** The key of each type of wafer in the counts, and its name in the game. */
const WAFERS: Record<string, string> = { silicon: 'Silicon', explosive: 'GaN', ricochet: 'AlTiC', sic: 'SiC', taiko: 'TAIKO', thrown: 'Dummy (Practice)' };
const WEAPONS = ['laser', 'xray', 'litho', 'cryo', 'killall', 'emo', 'lock'] as const;
const WAYS: Record<string, string> = { whatsapp: 'WhatsApp', link: 'Copy link', picture: 'Save image' };

function element(tag: string, text = '') {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
}
/** Each line is a name, its value for the bar, and what to write next to it. */
function section(title: string, about: string, lines: [string, number, string][]) {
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
  box.append(element('h2', title), element('p', about), rows);
  return box;
}
function draw(s: Record<string, Row[]>) {
  const total = s.totals[0], runs = s.runs[0], lots = s.lots[0], practice = s.practice[0], counts = s.counts[0], weapons = s.weapons[0], progress = s.progress[0];
  const wafers = Object.entries(WAFERS).map(([key, name]) => ({ name, n: Number({ ...counts, ...practice }[key] ?? 0) }));
  const tossed = wafers.reduce((sum, w) => sum + w.n, 0);
  const tiles = element('dl');
  for (const [name, text] of [
    ['Players', whole(total.players)], ['New players', whole(total.fresh)], ['Came back another day', whole(total.returned)],
    ['Visits', whole(total.visits)], ['Time played', span(s.modes.reduce((sum, m) => sum + m.seconds, 0))], ['Average load', `${(total.load ?? 0).toFixed(1)} s`],
    ['Best score since the fresh start', whole(total.score)], ['Best throw', `${(total.metres ?? 0).toFixed(1)} m`], ['Best streak', whole(total.streak)],
    ['Wafers tossed', whole(tossed)], ['Zombies bonked', whole(counts.bonked)], ['Workers hit', whole(counts.injured)],
  ]) {
    const div = element('div');
    div.append(element('dt', name), element('dd', text));
    tiles.append(div);
  }
  /** All of a list, with those nobody has. */
  const reached = (list: { id: string; name: string }[], got: Row[]) => list
    .map(({ id, name }) => ({ name, n: Number(got.find((g) => g.id === id)?.players ?? 0) }))
    .sort((a, b) => b.n - a.n).map(({ name, n }): [string, number, string] => [name, n, `${whole(n)} · ${share(n, total.players)}`]);
  /** Upgrades that improve the same thing are told apart by the number in their id. */
  const upgrades = nodes.map((n) => ({ id: n.id, name: `${TRACKS[n.track].name} (${n.id})` }));
  /** How long it took to get to each wave, or number of upgrades, that anyone has reached. */
  const milestones = (key: string, name: (n: string) => string) => Object.keys(progress).filter((k) => new RegExp(`^${key}\\d+$`).test(k) && progress[`${k}_players`])
    .map((k): [string, number, string] => [name(k.slice(key.length)), progress[k], `${span(progress[k])} · ${whole(progress[`${k}_players`])}`]);
  stats.replaceChildren(tiles,
    section('Modes', 'Players, times started, time played', s.modes.map((m) => [MODES[m.mode] ?? m.mode, m.players, `${whole(m.players)} · ${whole(m.plays)}× · ${span(m.seconds)}`])),
    section('Players per day', 'Days in UTC', s.days.map((d) => [d.day, d.players, whole(d.players)])),
    // The four on how runs go and the upgrades count only what was played since the fresh start; see SINCE in the function.
    section('Zombie attack: where runs end', `Since the fresh start: ${whole(runs.runs)} runs, on average ${span(runs.seconds)} and ${whole(runs.kills)} zombies. Runs that ended there, and their average time`, s.waves.map((w) => [`Wave ${w.wave}`, w.runs, `${whole(w.runs)} · ${span(w.seconds)}`])),
    section('Zombie attack: length of a run', 'Finished runs since the fresh start, without pauses', s.lengths.map((l) => [l.minutes ? `From ${l.minutes} min` : 'Under 1 min', l.runs, `${whole(l.runs)} · ${share(l.runs, runs.runs)}`])),
    section('Zombie attack: time to progress', 'Average time in finished runs since the fresh start until each was reached, and players who did', [...milestones('wave', (n) => `Wave ${n}`), ...milestones('upgrades', (n) => `${n} ${n === '1' ? 'upgrade' : 'upgrades'}`)]),
    section('Zombie attack: weapons used', 'Since the fresh start: times fired, players who fired it, players who own it', WEAPONS.map((w) => [TRACKS[w].name, weapons[w] ?? 0, `${whole(weapons[w])}× · ${whole(weapons[`${w}_players`])} of ${whole(s.upgrades.find((u) => u.id === `${w}1`)?.players)}`])),
    section('Wafers tossed', 'By type, in all modes', wafers.map(({ name, n }) => [name, n, `${whole(n)} · ${share(n, tossed)}`])),
    section('Achievements', 'Players who have earned each', reached(BADGES.map((b) => ({ id: b.id, name: b.title })), s.badges)),
    section('Upgrades', 'Players who have unlocked each since the fresh start', reached(upgrades, s.upgrades)),
    section('Olympics and Practice', 'Totals and averages', [
      ['Olympics: lots finished', 0, whole(lots.lots)], ['Olympics: longest throw of a lot', 0, `${(lots.best ?? 0).toFixed(1)} m`], ['Olympics: injured in a lot', 0, (lots.injured ?? 0).toFixed(1)],
      ['Practice: throws', 0, whole(practice.thrown)], ['Practice: accuracy', 0, share(practice.closed ?? 0, practice.thrown ?? 0)],
    ]),
    section('Devices', 'Players, frames per second, players below 30', s.devices.map((d) => [d.touch ? 'Touch' : 'Mouse', d.players, `${whole(d.players)} · ${d.fps === null ? '–' : whole(d.fps)} fps · ${whole(d.slow)} slow`])),
    section('Countries', 'Players', s.countries.map((c) => [c.country || 'Unknown', c.players, whole(c.players)])),
    section('Shares', 'Taps on a share button', s.shares.map((w) => [WAYS[w.way] ?? String(w.way), w.times, whole(w.times)])),
    section('Errors', 'Players affected, times, last seen', s.errors.map((e) => [String(e.message), e.players, `${whole(e.players)} · ${whole(e.times)}× · ${new Date(e.last).toISOString().slice(0, 10)}`])),
  );
}

/** The players on the World board, each with a button to hide it. */
async function loadWorld(saved: string) {
  const headers = { Authorization: `Bearer ${saved}` }, say = (text: string) => { $('world-message').textContent = text; };
  const answer = await fetch('api/moderate', { headers });
  if (!answer.ok) throw new Error(`The World board answered ${answer.status}.`);
  const { players } = await answer.json() as { players: Row[] };
  $('world').hidden = false;
  $('world').querySelector('table')!.replaceChildren(...players.map((p) => {
    const tr = element('tr'), cell = element('td'), button = element('button', p.hidden ? 'Show' : 'Hide') as HTMLButtonElement;
    tr.className = p.hidden ? 'off' : '';
    button.setAttribute('aria-label', `${button.textContent} ${p.name}`);
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const done = await fetch('api/moderate', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: p.id, hidden: !p.hidden }) });
        if (!done.ok) throw new Error();
        say(`${p.name} is ${p.hidden ? 'shown again' : 'hidden'}.`);
        await loadWorld(saved);
      } catch {
        say('That did not work. Please try again.');
        button.disabled = false;
      }
    });
    cell.append(button);
    tr.append(element('th', `${p.name}${p.country ? ` (${p.country})` : ''}`), element('td', p.score === null ? '–' : whole(p.score)), element('td', p.metres === null ? '–' : `${Number(p.metres).toFixed(1)} m`), cell);
    return tr;
  }));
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
  const mine = ++asked;
  message.textContent = 'Loading…';
  try {
    const answer = await fetch(`api/diagnostics?days=${days.value}`, { headers: { Authorization: `Bearer ${saved}` } });
    if (mine !== asked) return;
    if (answer.status === 401) {
      localStorage.removeItem(STATS_KEY);
      await load();
      message.textContent = 'That key is not right.';
      return;
    }
    if (answer.status === 503) throw new Error('The database or the key is not set up in Cloudflare Pages; see README.md.');
    if (!answer.ok) throw new Error(`The server answered ${answer.status}.`);
    const result = await answer.json();
    if (mine !== asked) return;
    draw(result);
    void loadWorld(saved).catch((e) => { $('world').hidden = false; $('world-message').textContent = String(e.message); });
    message.textContent = 'Games played in this browser are not counted while the key is saved in it.';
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
