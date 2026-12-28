import { isBossWave } from './balance';

/* What the statistics page works out from the numbers of functions/api/diagnostics.ts, without page or network. */

export type Row = Record<string, any>;
export type Stats = Record<string, Row[]>;

/** Fewer players or runs than this say nothing. */
export const ENOUGH = 5;
/** Nobody gets this far. Anyone can send events, so a wave may be any number; the function takes none above this. */
export const LAST_WAVE = 200;
/** The technology nodes by the number that runs and nights are sent with; without one, it is the first. */
export const NODE_NAMES = ['28 nm', '14 nm', '7 nm', '5 nm'];
export const percent = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

export interface Wave { wave: number; boss: boolean; ended: number; reached: number; /** Average length of the runs that ended there. */ seconds: number | null }
/** Every wave up to the last one that a run ended in: how many runs got there, and how many ended there. */
export function wavesOf(rows: Row[]): Wave[] {
  const known = rows.filter((r) => Number.isInteger(r.wave) && r.wave >= 1 && r.wave <= LAST_WAVE);
  const waves: Wave[] = [];
  let reached = known.reduce((sum, r) => sum + r.runs, 0);
  for (let wave = 1; reached > 0; wave++) {
    const row = known.find((r) => r.wave === wave), ended = row?.runs ?? 0;
    waves.push({ wave, boss: isBossWave(wave), ended, reached, seconds: row?.seconds ?? null });
    reached -= ended;
  }
  return waves;
}

/** Visits are grouped by the seconds they took to load: each group begins at one of these and ends at the next, the last one at LONGEST.
    What took longer is no loading time: the device slept, or the page was out of sight, which older versions of the game did not notice. */
export const LOADS = [0, 1, 1.5, 2, 3, 4, 5, 7, 10, 15, 20, 30], LONGEST = 60;
/** The seconds that a part of the visits, such as 0.5 for half, took at most: about, as only the groups are known. */
export function loadOf(counts: number[], part: number) {
  let left = counts.reduce((a, b) => a + b, 0) * part;
  if (!left) return null;
  const i = counts.findIndex((n) => (left -= n) <= 1e-9), from = LOADS[i];
  return from + ((LOADS[i + 1] ?? LONGEST) - from) * (1 + left / counts[i]);
}
/** Visits in each group by kind of device, of one row of `loads` or of several together. */
export const loadsOf = (rows: Row[], ...kinds: ('mouse' | 'touch')[]) => LOADS.map((_, i) => rows.reduce((sum, r) => sum + kinds.reduce((n, k) => n + Number(r[`${k}${i}`] ?? 0), 0), 0));

const DAY = 86_400_000;
/** Every day from the first one of the period, or of the statistics if they are younger, to today; the server leaves out those without players. */
export function daysOf(rows: Row[], period: number, began: number | null, now: number): Row[] {
  const today = Math.floor(now / DAY), first = began === null ? today : Math.floor(began / DAY);
  const from = Math.min(today, period ? Math.max(first, today - period + 1) : first);
  return Array.from({ length: today - from + 1 }, (_, i) => {
    const day = new Date((from + i) * DAY).toISOString().slice(0, 10);
    return rows.find((r) => r.day === day) ?? { day };
  });
}

/** Visits by weekday, from Sunday, and hour, moved from UTC by `shift` hours. */
export function weekOf(rows: Row[], shift: number) {
  const week = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const { hour, visits } of rows) {
    const h = (((hour + Math.round(shift)) % 168) + 168) % 168;
    week[Math.floor(h / 24)][h % 24] += visits;
  }
  return week;
}
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const clockOf = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/** How much a number has changed since the period before, or '' when that is not known: for all time, and when the statistics are younger. */
export function change(now: number, before: number, { began, now: at }: Row, days: number) {
  if (!days || began === null || !before) return '';
  const start = (Math.floor(at / DAY) - days + 1) * DAY;
  if (began > 2 * start - at) return '';
  const by = percent(now - before, before);
  return `${by > 0 ? '+' : by < 0 ? '−' : '±'}${Math.abs(by)}%`;
}

/** What players do after a run that ended in a wave; see `after` in the function. */
export const feltOf = (rows: Row[]) => rows.filter((r) => Number.isInteger(r.wave) && r.wave >= 1 && r.wave <= LAST_WAVE && r.runs >= ENOUGH);

/** Weapons and special wafers: how many of their owners use them. `id` is the count and, with a 1, the first upgrade. */
export function abilitiesOf(s: Stats, ids: { id: string; name: string }[]) {
  return ids.map(({ id, name }) => {
    const users = Number(s.weapons[0][`${id}_players`] ?? 0);
    // Who used one and has started over since does not own it any more.
    return { id, name, uses: Number(s.weapons[0][id] ?? 0), users, owners: Math.max(users, Number(s.upgrades.find((u) => u.id === `${id}1`)?.players ?? 0)) };
  });
}

/** What is worth a look, in one sentence each. */
export function insights(s: Stats, shift: number, abilities: ReturnType<typeof abilitiesOf>): string[] {
  const found: string[] = [], funnel = s.funnel[0], total = s.totals[0];

  const steps: [string, number][] = [['open the game but never start a mode', funnel.played], ['play, but never try Zombie attack', funnel.attacked], ['try Zombie attack but never finish a run', funnel.runs1], ['finish a run, but not a third one', funnel.runs3]];
  const lost = steps.map(([what, left], i) => ({ what, n: (i ? steps[i - 1][1] : funnel.visited) - left })).sort((a, b) => b.n - a.n)[0];
  if (funnel.visited >= ENOUGH && lost.n > 0) found.push(`Most players are lost here: ${lost.n} of ${funnel.visited} (${percent(lost.n, funnel.visited)}%) ${lost.what}.`);

  const next = s.retention[0];
  if (next.of1 >= ENOUGH) found.push(`${percent(next.day1, next.of1)}% of new players come back on a later day${next.of7 >= ENOUGH ? `, and ${percent(next.day7, next.of7)}% are still there after a week` : ''}.`);

  const hard = wavesOf(s.waves).filter((w) => w.reached >= 2 * ENOUGH).sort((a, b) => b.ended / b.reached - a.ended / a.reached)[0];
  if (hard) found.push(`Wave ${hard.wave}${hard.boss ? ', a boss fight,' : ''} is the hardest: it ends ${percent(hard.ended, hard.reached)}% of the runs that get there.`);

  const bitter = feltOf(s.after).filter((r) => r.runs >= 2 * ENOUGH && r.stopped).sort((a, b) => b.stopped / b.runs - a.stopped / a.runs)[0];
  if (bitter) found.push(`Losing in wave ${bitter.wave} puts off the most: after ${percent(bitter.stopped, bitter.runs)}% of these runs the player finished no other within a day.`);

  const tries = s.attempts.filter((r) => r.players >= ENOUGH), first = tries[0], last = tries[tries.length - 1];
  if (tries.length > 1 && first.run === 1) found.push(`The first run gets to wave ${first.wave.toFixed(1)} on average, run ${last.run} to wave ${last.wave.toFixed(1)}.`);
  const stuck = tries.find((r) => r.run > 1 && r.better / r.players < 0.25);
  if (stuck) found.push(`Progress slows at run ${stuck.run}: only ${percent(stuck.better, stuck.players)}% get further than ever before.`);

  const idle = abilities.filter((a) => a.owners >= ENOUGH).sort((a, b) => a.users / a.owners - b.users / b.owners)[0];
  if (idle && idle.users / idle.owners < 0.7) found.push(`${idle.name} is the least used: ${idle.users} of its ${idle.owners} owners have used it.`);

  const week = weekOf(s.hours, shift), most = Math.max(...week.flat());
  if (most >= ENOUGH) {
    const day = week.findIndex((hours) => hours.includes(most));
    found.push(`The busiest hour is ${WEEKDAYS[day]} at ${clockOf(week[day].indexOf(most))}, your time.`);
  }

  const touch = s.habits.filter((h) => h.touch && h.fps !== null), players = (rows: Row[]) => rows.reduce((sum, h) => sum + h.players, 0);
  const slow = players(touch.filter((h) => h.fps < 30));
  if (players(touch) >= ENOUGH) found.push(slow ? `${percent(slow, players(touch))}% of the players on touch devices get less than 30 frames per second.` : 'Everyone on a touch device gets at least 30 frames per second.');

  const error = [...s.errors].sort((a, b) => b.players - a.players)[0];
  if (error) found.push(`The most common error affects ${error.players} of ${total.players} players: ${error.message}`);
  return found;
}
