/* What the owner's page at /stats is told: the play statistics, summed up. Handles no address itself.
   D1 charges for every row that is read, also for reading again what the database has put aside or sorted, and stops all of the account after 5 million in a day.
   So the events are read twice only: once by player and day (PEOPLE), and once for the runs, nights, lots, shares and errors (RESULTS). Everything else comes from what these two make of them. */

import { BADGES, TAKEN_BACK } from '../src/badges';
import { WEB, type WebNode } from '../src/balance';
import { LOADS, LONGEST } from '../src/insights';
import { RELEASE } from '../src/world';
import { DAY, type Database, run } from './shared';

type Row = Record<string, any>;

export const MODES = ['defense', 'olympics', 'practice'];
const WEAPONS = ['laser', 'xray', 'litho', 'cryo', 'killall', 'emo', 'lock'], SPECIAL = ['explosive', 'ricochet', 'sic', 'taiko'];
/** What is counted in all modes but Practice, and in Practice. */
const COUNTS = ['silicon', ...SPECIAL, 'bonked', 'injured'], DUMMIES = ['thrown', 'closed'];
/** Waves and numbers of upgrades for which `progress` tells how long it took to get there. */
const WAVES = [5, 10, 15, 20, 30, 40, 50, 60], UPGRADES = [1, 5, 10, 20, 30, 40, 60, 80];
/** Runs are grouped by length: each group begins at one of these minutes and ends at the next. */
const LENGTHS = [30, 20, 15, 10, 5, 3, 2, 1];
/** Days after the first one for which `retention` tells who was still there. */
const LATER = [1, 2, 3, 5, 7, 14, 21, 30, 60, 90];
/** Players are grouped by the minutes they have played, and by their frames per second, like LENGTHS. */
const MINUTES = [180, 60, 30, 15, 5, 1], FPS = [55, 45, 30, 20];
const HOURS = Array.from({ length: 24 }, (_, h) => h);

const list = (parts: string[]) => parts.join(', ');
/** For sums and averages. REAL, as a sum of integers may overflow. */
const amount = (key: string) => `CAST(json_extract(data, '$.${key}') AS REAL)`;
/** Zombie attack began again with this release, so what tells how it plays counts only from there. Everything else goes on: players, visits, time, wafers, zombies, the other modes. */
const SINCE = `${amount('release')} >= ${RELEASE}`;
/** The group that `what` belongs to: the first of `starts` that it reaches, or 0. */
const group = (what: string, starts: number[], unit = 1) => `CASE ${starts.map((n) => `WHEN ${what} >= ${n * unit} THEN ${n}`).join(' ')} ELSE 0 END`;
/** Players who have asked to be erased are gone from everything here, even while some of their events are still to be deleted. */
const KNOWN = '(player IN (SELECT id FROM players WHERE erased IS NOT NULL)) IS NOT TRUE';
const fields = (columns: Record<string, string>) => `json_object(${list(Object.entries(columns).map(([k, v]) => `'${k}', ${v}`))})`;
/** A list of rows as one value, since a statement can only answer with a single table; and one row that sums up all of `from`. */
const rows = (columns: Record<string, string>, from: string) => `(SELECT json_group_array(${fields(columns)}) FROM ${from})`;
const one = (columns: Record<string, string>, from: string) => `(SELECT json_array(${fields(columns)}) FROM ${from})`;
const same = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, k]));

/* In all of them ?1 is the start of the period, which is the start of a day, and ?2 the time now. D1 passes numbers as REAL. */
const NOW = 'CAST(?2 AS INTEGER)', FIRST_DAY = `CAST(?1 AS INTEGER) / ${DAY}`;
/** In the period of the same length before this one. Nothing for all time. */
const EARLIER = '< ?1 AND at >= 2 * ?1 - ?2';
const TIME = "name = 'time'", FOUGHT = `${TIME} AND mode = 'defense' AND ${SINCE}`;

/** What a player did on a day. All of them are sums, so that they can be added up over the days, or over the players. */
const DEEDS: Record<string, string> = {
  visits: "SUM(name = 'visit')",
  ...Object.fromEntries(LOADS.map((from, i) => [`load${i}`, `SUM(name = 'visit' AND ${amount('load')} >= ${from} AND ${amount('load')} ${i + 1 < LOADS.length ? `< ${LOADS[i + 1]}` : `<= ${LONGEST}`})`])),
  plays: "SUM(name = 'play')", runs: "SUM(name = 'run')",
  times: `SUM(${TIME})`, seconds: `SUM(${amount('seconds')}) FILTER (WHERE ${TIME})`, frames: `SUM(${amount('fps')} * ${amount('seconds')}) FILTER (WHERE ${TIME})`,
  ...Object.fromEntries(MODES.flatMap((m) => [
    [m, `SUM(${amount('seconds')}) FILTER (WHERE ${TIME} AND mode = '${m}')`], [`${m}_plays`, `SUM(name = 'play' AND mode = '${m}')`], [`${m}_seen`, `SUM(name IN ('play', 'time') AND mode = '${m}')`],
  ])),
  ...Object.fromEntries(COUNTS.map((k) => [`all_${k}`, `SUM(${amount(k)}) FILTER (WHERE ${TIME})`])),
  ...Object.fromEntries(DUMMIES.map((k) => [k, `SUM(${amount(k)}) FILTER (WHERE ${TIME} AND mode = 'practice')`])),
  ...Object.fromEntries([...WEAPONS, ...SPECIAL].map((w) => [w, `SUM(${amount(w)}) FILTER (WHERE ${FOUGHT})`])),
  ...Object.fromEntries(HOURS.map((h) => [`hour${h}`, `SUM(name = 'visit' AND at / 3600000 % 24 = ${h})`])),
};
/** The visits of a day by loading time, for each kind of device: `mouse0` is the first of LOADS. */
const LOADED = ['mouse', 'touch'].flatMap((kind, touch) => LOADS.map((_, i) => ({ key: `${kind}${i}`, sum: `COALESCE(SUM(load${i}) FILTER (WHERE touch = ${touch}), 0)` })));
const deeds = Object.keys(DEEDS), byDay = deeds.filter((k) => !/^load\d/.test(k)), summed = (keys: string[]) => list(keys.map((k) => `SUM(${k}) AS ${k}`));
/** Grouped by the index of the events, so that nothing needs to be sorted. */
const PEOPLE = `WITH deeds AS MATERIALIZED (
    SELECT player, at / ${DAY} AS day, MIN(at) AS began, SUM(at ${EARLIER}) AS before, SUM(name = 'visit' AND at ${EARLIER}) AS visits_before, SUM(${amount('seconds')}) FILTER (WHERE ${TIME} AND at ${EARLIER}) AS seconds_before,
      ${list(deeds.map((k) => `${DEEDS[k]} AS ${k}`))}
    FROM events WHERE ${KNOWN} GROUP BY player, at / ${DAY}
  ), days AS MATERIALIZED (
    SELECT day, COUNT(*) AS players, COALESCE(SUM(first / ${DAY} = day), 0) AS fresh, ${summed(byDay)}, ${list(LOADED.map(({ key, sum }) => `${sum} AS ${key}`))} FROM deeds LEFT JOIN players ON id = player WHERE day >= ${FIRST_DAY} GROUP BY day
  ), each AS MATERIALIZED (
    SELECT player, SUM(visits > 0) AS there, ${summed(['visits', 'plays', 'runs', 'times', 'seconds', 'frames', 'defense_plays', ...MODES.map((m) => `${m}_seen`), ...WEAPONS, ...SPECIAL])} FROM deeds WHERE day >= ${FIRST_DAY} GROUP BY player
  ), habits AS MATERIALIZED (
    SELECT touch, ${group('seconds', MINUTES, 60)} AS minutes, CASE WHEN fps IS NULL THEN NULL ELSE ${group('fps', FPS)} END AS rate, COUNT(*) AS players,
      SUM(fps < 30) FILTER (WHERE last >= ?1) AS slow, SUM(fps) FILTER (WHERE last >= ?1) AS fps, COUNT(fps) FILTER (WHERE last >= ?1) AS known
    FROM (SELECT *, frames / seconds AS fps FROM each JOIN players ON id = player WHERE times > 0) GROUP BY 1, 2, 3
  ) SELECT
    ${rows({ day: `date(day * 86400, 'unixepoch')`, ...same('players', 'fresh', 'visits'), ...Object.fromEntries(MODES.map((m) => [m, `COALESCE(${m}, 0)`])) }, 'days')} AS days,
    ${rows({ day: `date(day * 86400, 'unixepoch')`, ...same(...LOADED.map((l) => l.key)) }, `days WHERE ${LOADED.map((l) => l.key).join(' + ')} > 0`)} AS loads,
    ${rows(same('weekday', ...HOURS.map((h) => `hour${h}`)), `(SELECT (day + 4) % 7 AS weekday, ${summed(HOURS.map((h) => `hour${h}`))} FROM days GROUP BY 1)`)} AS hours,
    ${one({ visits: 'COALESCE(SUM(visits), 0)', ...Object.fromEntries(MODES.flatMap((m) => [[m, `COALESCE(SUM(${m}), 0)`], [`${m}_plays`, `SUM(${m}_plays)`]])) }, 'days')} AS sums,
    ${one(Object.fromEntries(COUNTS.map((k) => [k, `SUM(all_${k})`])), 'days')} AS counts,
    ${one(Object.fromEntries(DUMMIES.map((k) => [k, `SUM(${k})`])), 'days')} AS practice,
    ${one(Object.fromEntries([...WEAPONS, ...SPECIAL].map((w) => [w, `SUM(${w})`])), 'days')} AS weapons,
    ${one({ returned: 'COUNT(*) FILTER (WHERE there > 1)', ...Object.fromEntries([...MODES.map((m) => `${m}_seen`), ...WEAPONS, ...SPECIAL].map((k) => [k, `COUNT(*) FILTER (WHERE ${k} > 0)`])) }, 'each')} AS users,
    ${one({ visited: 'COUNT(*)', played: 'COALESCE(SUM(plays + runs > 0), 0)', attacked: 'COALESCE(SUM(defense_plays + runs > 0), 0)', ...Object.fromEntries([1, 3, 10].map((n) => [`runs${n}`, `COALESCE(SUM(runs >= ${n}), 0)`])) }, 'each WHERE visits + plays + runs > 0')} AS funnel,
    ${one({ began: 'MIN(began)', players: 'COUNT(DISTINCT player) FILTER (WHERE before)', visits: 'COALESCE(SUM(visits_before), 0)', seconds: 'COALESCE(SUM(seconds_before), 0)' }, 'deeds')} AS before,
    ${rows({ ...same('touch', 'minutes', 'players', 'slow', 'known'), fps: 'rate', sum: 'fps' }, 'habits')} AS habits`;

/** Runs since the fresh start, one after another for each player. A player's runs count from the first one, however old; the period only chooses which of them are told.
    After a move to another node the upgrades are gone and the waves are harder, and after going back the player knows the game. So the questions about waves and upgrades
    count only the `first` time through: the runs on 28 nm from before a player's first run that is `later`, on another node or marked `again`. */
const RESULTS = `WITH results AS MATERIALIZED (
    SELECT rowid AS id, player, at, name, ${list(['wave', 'upgrades', 'seconds', 'kills', 'best', 'injured', 'score'].map((k) => `${amount(k)} AS ${k}`))},
      COALESCE(${amount('node')}, 0) AS node, COALESCE(${amount('node')}, 0) <> 0 OR COALESCE(${amount('again')}, 0) <> 0 AS later, json_extract(data, CASE name WHEN 'share' THEN '$.way' ELSE '$.message' END) AS what
    FROM events WHERE (name IN ('lot', 'share', 'error') OR (name IN ('run', 'night') AND ${SINCE})) AND ${KNOWN}
  ), runs AS MATERIALIZED (
    SELECT player, at, wave, upgrades, seconds, kills, score, node, COALESCE(moved, 0) = 0 AND NOT later AS first, COALESCE(moved, 0) = 0 AS last_first,
      record, last_at, last_wave, before + 1 AS n, COALESCE(spent, 0) + seconds AS total, CASE before WHEN 0 THEN upgrades ELSE brought END AS brought FROM (
      SELECT *, SUM(later) OVER earlier AS moved, COUNT(*) OVER earlier AS before, SUM(seconds) OVER earlier AS spent, MAX(wave) OVER earlier AS record, FIRST_VALUE(upgrades) OVER earlier AS brought, LAST_VALUE(at) OVER earlier AS last_at, LAST_VALUE(wave) OVER earlier AS last_wave
      FROM results WHERE name = 'run' WINDOW earlier AS (PARTITION BY player ORDER BY id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)
    )
  ), ends AS MATERIALIZED (
    SELECT first, wave, CASE WHEN first AND brought = 0 AND n <= 50 THEN n END AS n, MAX(node) AS node, COUNT(*) AS runs, SUM(seconds) AS seconds, COUNT(seconds) AS timed, SUM(kills) AS kills, COUNT(kills) AS counted, COUNT(*) FILTER (WHERE at < ?2 - ${DAY}) AS old, COALESCE(SUM(wave > record), 0) AS better,
      ${list([...LENGTHS, 0].map((n) => `SUM(minutes = ${n}) AS minutes${n}`))}, ${list([...UPGRADES, 0].map((n) => `SUM(owned = ${n}) AS owned${n}`))}
    FROM (SELECT *, ${group('seconds', LENGTHS, 60)} AS minutes, ${group('upgrades', [...UPGRADES].reverse())} AS owned FROM runs WHERE at >= ?1) GROUP BY 1, 2, 3
  ), nexts AS MATERIALIZED (
    SELECT last_wave, SUM(at - seconds * 1000 - last_at < 300000) AS again, SUM(at - last_at <= ${DAY}) AS soon FROM runs WHERE last_first AND last_at >= ?1 AND last_at < ?2 - ${DAY} GROUP BY 1
  ), others AS MATERIALIZED (
    SELECT name, CASE name WHEN 'lot' THEN CASE WHEN best >= 0 AND best < 200 THEN CAST(best / 5 AS INTEGER) * 5 END ELSE what END AS what, COUNT(*) AS times, COUNT(DISTINCT player) AS players, MAX(at) AS last,
      ${list(['best', 'injured'].map((k) => `SUM(${k}) AS ${k}, COUNT(${k}) AS ${k}_known`))}
    FROM results WHERE name NOT IN ('run', 'night') AND at >= ?1 GROUP BY 1, 2
  ) SELECT
    ${one({
      runs: 'COALESCE(SUM(runs), 0)', seconds: 'SUM(seconds) / SUM(timed)', kills: 'SUM(kills) / SUM(counted)', ...Object.fromEntries([...LENGTHS, 0].map((n) => [`minutes${n}`, `SUM(minutes${n})`])),
      ...Object.fromEntries([...UPGRADES, 0].flatMap((n) => [[`owned${n}`, `SUM(owned${n})`], [`wave${n}`, `SUM(wave * owned${n}) / SUM(owned${n}) FILTER (WHERE wave IS NOT NULL)`]])),
    }, 'ends WHERE first')} AS sums,
    ${one({ lots: 'COALESCE(SUM(times), 0)', best: 'SUM(best) / SUM(best_known)', injured: 'SUM(injured) / SUM(injured_known)' }, "others WHERE name = 'lot'")} AS lots,
    ${one({ nights: 'COUNT(*)', players: 'COUNT(DISTINCT player)', seconds: 'AVG(seconds)', longest: 'MAX(seconds)', kills: 'AVG(kills)', ...Object.fromEntries([...LENGTHS, 0].map((n) => [`minutes${n}`, `COUNT(*) FILTER (WHERE minutes = ${n})`])) },
      `(SELECT *, ${group('seconds', LENGTHS, 60)} AS minutes FROM results WHERE name = 'night' AND at >= ?1)`)} AS nights,
    ${rows(same('wave', 'runs', 'seconds'), '(SELECT wave, SUM(runs) AS runs, SUM(seconds) / SUM(timed) AS seconds FROM ends WHERE first GROUP BY 1 ORDER BY 1 LIMIT 200)')} AS waves,
    ${rows({ ...same('wave', 'runs'), again: 'COALESCE(again, 0)', stopped: 'runs - COALESCE(soon, 0)' }, '(SELECT wave, SUM(old) AS runs FROM ends WHERE first GROUP BY 1 HAVING SUM(old) > 0 ORDER BY 1 LIMIT 200) LEFT JOIN nexts ON last_wave IS wave')} AS after,
    ${rows(same('run', 'players', 'wave', 'seconds', 'better'), '(SELECT n AS run, SUM(runs) AS players, SUM(wave * runs) / SUM(runs) FILTER (WHERE wave IS NOT NULL) AS wave, SUM(seconds) / SUM(timed) AS seconds, SUM(better) AS better FROM ends WHERE n IS NOT NULL GROUP BY 1)')} AS attempts,
    ${one(Object.fromEntries([...WAVES.map((n) => `wave${n}`), ...UPGRADES.map((n) => `upgrades${n}`)].flatMap((k) => [[k, `AVG(${k})`], [`${k}_players`, `COUNT(${k})`]])),
      `(SELECT ${list([...WAVES.map((n) => `MIN(total) FILTER (WHERE first AND wave >= ${n}) AS wave${n}`), ...UPGRADES.map((n) => `MIN(total - seconds) FILTER (WHERE first AND upgrades >= ${n}) AS upgrades${n}`)])} FROM runs WHERE brought = 0 GROUP BY player HAVING MAX(at) >= ?1)`)} AS progress,
    ${one(Object.fromEntries([10, 50, 90].map((n) => [`under${n}`, `MIN(seconds) FILTER (WHERE place * 100 >= runs * ${n})`])),
      '(SELECT seconds, SUM(n) OVER (ORDER BY seconds ROWS UNBOUNDED PRECEDING) AS place FROM (SELECT seconds, COUNT(*) AS n FROM runs WHERE first AND at >= ?1 GROUP BY seconds)), (SELECT SUM(runs) AS runs FROM ends WHERE first)')} AS spread,
    ${rows(same('node', 'players', 'runs', 'wave', 'best', 'seconds', 'score'), `(SELECT node, COUNT(DISTINCT player) AS players, COUNT(*) AS runs, AVG(wave) AS wave, MAX(wave) AS best, MAX(score) AS score,
        AVG(seconds) FILTER (WHERE place IN ((timed + 1) / 2, (timed + 2) / 2)) AS seconds
      FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY node ORDER BY seconds NULLS LAST) AS place, COUNT(seconds) OVER (PARTITION BY node) AS timed
        FROM runs WHERE (SELECT MAX(node) FROM ends) > 0 AND at >= ?1) GROUP BY node ORDER BY node)`)} AS nodes,
    ${rows({ metres: 'what', lots: 'times' }, "others WHERE name = 'lot' AND what IS NOT NULL")} AS throws,
    ${rows({ way: 'what', times: 'times' }, "(SELECT * FROM others WHERE name = 'share' ORDER BY times DESC LIMIT 20)")} AS shares,
    ${rows({ message: 'what', ...same('times', 'players', 'last') }, "(SELECT * FROM others WHERE name = 'error' ORDER BY last DESC LIMIT 50)")} AS errors`;

const TOTALS = `SELECT COUNT(*) FILTER (WHERE last >= ?1) AS players, COUNT(*) FILTER (WHERE last >= ?1 AND first >= ?1) AS fresh, COUNT(*) FILTER (WHERE first ${EARLIER.replace('at', 'first')}) AS fresh_before,
    MAX(score) FILTER (WHERE last >= ?1 AND release >= ${RELEASE}) AS score, MAX(metres) FILTER (WHERE last >= ?1) AS metres, MAX(streak) FILTER (WHERE last >= ?1) AS streak,
    ${list([0, 1].map((n) => `COUNT(*) FILTER (WHERE last >= ?1 AND touch = ${n}) AS touch${n}`))},
    ${list(LATER.flatMap((n) => [`COUNT(*) FILTER (WHERE first >= ?1 AND ${NOW} / ${DAY} - first / ${DAY} > ${n}) AS of${n}`, `COUNT(*) FILTER (WHERE first >= ?1 AND ${NOW} / ${DAY} - first / ${DAY} > ${n} AND last / ${DAY} - first / ${DAY} >= ${n}) AS day${n}`]))}
  FROM players WHERE erased IS NULL`;
const COUNTRIES = 'SELECT country, COUNT(*) AS players FROM players WHERE last >= ?1 AND erased IS NULL GROUP BY country ORDER BY players DESC LIMIT 100';
const all = (n: WebNode): string[] => [n.id, ...n.next.flatMap(all)];
/** How many players have each. Looked for in the text, as D1 would charge for every id in the list of every player. */
const owners = (column: string, ids: string[], release: (id: string) => boolean) => `SELECT ${list(ids.map((id) => `COUNT(*) FILTER (WHERE instr(${column}, '"${id}"')${release(id) ? ` AND release >= ${RELEASE}` : ''}) AS "${id}"`))} FROM players WHERE last >= ?1 AND erased IS NULL`;
/** D1 gives at most 100 columns. */
const portions = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
const STATEMENTS = [PEOPLE, RESULTS, TOTALS, COUNTRIES];
const BADGE_OWNERS = portions(BADGES.map((b) => b.id)).map((ids) => owners('badges', ids, (id) => TAKEN_BACK.includes(id))), UPGRADE_OWNERS = portions(all(WEB)).map((ids) => owners('upgrades', ids, () => true));

/** Everything that the page shows, from `since`, the start of a day, until `now`; 0 is for all time. `read` is the number of rows that D1 charges for it. */
export async function sumUp(db: Database, since: number, now: number) {
  const answers = await run(db, [...STATEMENTS, ...BADGE_OWNERS, ...UPGRADE_OWNERS].map((sql) => db.prepare(sql).bind(...(sql.includes('?2') ? [since, now] : [since]))));
  const [[people], [results], [totals], countries, ...owned] = answers.map((a) => a.results as Row[]);
  const p = Object.fromEntries(Object.entries(people).map(([k, v]) => [k, JSON.parse(v)])) as Record<string, Row[]>, r = Object.fromEntries(Object.entries(results).map(([k, v]) => [k, JSON.parse(v)])) as Record<string, Row[]>;
  const [sums] = p.sums, [users] = p.users, [ends] = r.sums, [nights] = r.nights;
  const pick = (from: Row, ...keys: string[]) => Object.fromEntries(keys.map((k) => [k, from[k]]));
  const holders = (list: Row[][]) => list.flatMap(([row]) => Object.entries(row)).filter(([, n]) => n > 0).map(([id, players]) => ({ id, players }));
  /** The groups that anyone is in, in order. */
  const grouped = (starts: number[], row: (n: number) => Row) => [0, ...starts].sort((a, b) => a - b).map(row).filter((g) => g.runs > 0);
  return {
    read: answers.reduce((sum, a) => sum + (a.meta?.rows_read ?? 0), 0),
    stats: {
      totals: [{ ...pick(totals, 'players', 'fresh'), returned: users.returned, visits: sums.visits, ...pick(totals, 'score', 'metres', 'streak') }],
      before: [{ began: p.before[0].began, now, ...pick(p.before[0], 'players', 'visits', 'seconds'), fresh: totals.fresh_before }],
      days: p.days.sort((a, b) => (a.day < b.day ? 1 : -1)),
      // Visits by day, kind of device and loading time; those without a time that makes sense are left out.
      loads: p.loads.sort((a, b) => (a.day < b.day ? 1 : -1)),
      // Hours of the week, from Sunday 0:00 in UTC.
      hours: p.hours.sort((a, b) => a.weekday - b.weekday).flatMap((d) => HOURS.map((h) => ({ hour: d.weekday * 24 + h, visits: d[`hour${h}`] }))).filter((h) => h.visits),
      // Of those who first came in the period, at least so many days ago: who has been there on that day or later.
      retention: [pick(totals, ...LATER.flatMap((n) => [`of${n}`, `day${n}`]))],
      // How far players get, each step a part of the one before. Not about how it plays, so runs of the first release count.
      funnel: p.funnel,
      // Players by time played and frame rate.
      habits: p.habits.map((h) => pick(h, 'touch', 'minutes', 'fps', 'players')),
      modes: MODES.map((mode) => ({ mode, players: users[`${mode}_seen`], plays: sums[`${mode}_plays`], seconds: sums[mode] })).filter((m) => m.players).sort((a, b) => b.players - a.players),
      runs: [pick(ends, 'runs', 'seconds', 'kills')],
      // Every run of each node, also after the first time through; only while there are runs beyond 28 nm.
      ...(r.nodes.length ? { nodes: r.nodes.sort((a, b) => a.node - b.node) } : {}),
      waves: r.waves,
      lengths: grouped(LENGTHS, (n) => ({ minutes: n, runs: ends[`minutes${n}`] })),
      // Night Shift, the endless runs. They are in none of the others here.
      nights: [pick(nights, 'nights', 'players', 'seconds', 'longest', 'kills')],
      dawns: grouped(LENGTHS, (n) => ({ minutes: n, runs: nights[`minutes${n}`] })),
      // Seconds spent in finished runs until a wave was reached, that run included, or until the run that began with so many upgrades.
      // Always counted from a player's first run since the fresh start; the period only chooses who played in it. Whoever began with upgrades brought them from another device, or from runs that were left.
      progress: r.progress,
      // Whether upgrades help: how far runs get that begin with so many.
      power: grouped(UPGRADES, (n) => ({ upgrades: n, runs: ends[`owned${n}`], wave: ends[`wave${n}`] })),
      // The length that a tenth, half and nine tenths of the runs stay under.
      spread: r.spread,
      // How hard it feels: what players do after a run that ended in a wave. `again`: they began the next one within 5 minutes; `stopped`: they finished none within a day.
      // Only runs that are more than a day old, as nobody knows yet about the others.
      after: r.after,
      // The progression curve: the first run of a player, the second, and so on; `better` are those that got further than all before. Whoever began with upgrades is left out, as in progress.
      attempts: r.attempts.sort((a, b) => a.run - b.run),
      // Unfinished runs count too.
      weapons: [Object.fromEntries([...WEAPONS, ...SPECIAL].flatMap((w) => [[w, p.weapons[0][w]], [`${w}_players`, users[w]]]))],
      lots: r.lots,
      // The longest throw of each lot, in steps of 5 m. Nobody throws 200 m.
      throws: r.throws.sort((a, b) => a.metres - b.metres),
      // Unlike runs and lots, these include games that were not finished. The dummy wafers are in practice.
      counts: p.counts,
      practice: p.practice,
      badges: holders(owned.slice(0, BADGE_OWNERS.length)),
      upgrades: holders(owned.slice(BADGE_OWNERS.length)),
      devices: [0, 1].filter((touch) => totals[`touch${touch}`]).map((touch) => {
        const mine = p.habits.filter((h) => h.touch === touch && h.known), add = (key: string) => mine.reduce((sum, h) => sum + h[key], 0);
        return { touch, players: totals[`touch${touch}`], slow: mine.length ? add('slow') : null, fps: mine.length ? add('sum') / add('known') : null };
      }),
      countries,
      shares: r.shares.sort((a, b) => b.times - a.times),
      errors: r.errors.sort((a, b) => b.last - a.last),
    },
  };
}
