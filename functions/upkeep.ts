/* Keeps the play statistics within their limits, and erases players from them. Handles no address itself.

   All of the account shares Cloudflare's free plan: 500 MB for a database, and in a day 100,000 written and 5 million read rows. Beyond that, the sync and the World board stop too.
   Of the written rows, the sync may take 30,000 and the World board 10,000. The statistics take at most 58,500, counting every row of an index as one more:
   - 32,000 for the places of the day (DAILY). An event takes one and writes 4 rows: its own, its index, the player and the count of the places. Whatever `upkeep` deletes takes places too, one for two rows;
   - 3,000 for new players (NEW), who have an index and a count of their own;
   - 15,000 for marking players as erased, once each, and there are never more (FULL);
   - 7,000 for deleting players at once (ERASED);
   - 1,440 for the totals on the menu, once a minute. */

import { DAY, type Database, run, takePlace } from './shared';

/** Places for events in a day, from everyone together. */
export const DAILY = 8_000;
/** New players in a day. */
export const NEW = 1_500;
/** Rows that are deleted at once in a day for players who ask to be erased. */
const ERASED = 3_500;
/** Days that events are kept, and players who have not been there since: 13 months. */
export const KEPT = 395;
/** The most that is stored, in units. An event is one, or two if it is of the kinds that the statistics page reads most often. So one look at that page stays far below what may be read in a day, whatever the events are.
    A player counts as much as 12 events, so there are at most 15,000, and 400 bytes count as one, which keeps all of it below 100 MB on the disk. */
export const FULL = 180_000;
const PLAYER = 12, BYTES = 400;
/** Units that a new event or player may turn out to be at most, with the longest texts and lists that are taken. They count as this until the next upkeep measures them. */
const NEWEST = 12;
/** The most that one day deletes: events and players who wait to be erased, then those that are too old. */
const WAITING = [6_000, 2_000], OLD = [3_000, 1_000];

/** The most that one event adds, since anyone can send events: a single forged one must not spoil the numbers. Real ones stay below it. */
const MOST = 2_000;
const sum = (keys: string[]) => `COALESCE(SUM(MIN(${MOST}, MAX(0, ${keys.map((k) => `COALESCE(CAST(json_extract(data, '$.${k}') AS INTEGER), 0)`).join(' + ')}))) FILTER (WHERE name = 'time'), 0)`;
/** Adds the events since the last time to the totals on the menu, and reads only those. To be run before any are deleted. One statement, so that two requests at once cannot add the same events twice; without new events it writes nothing. The menu takes them as they are for a minute after `at`; with 0 that stays as it was. */
export const addUp = (db: Database, at: number) => db.prepare(`INSERT INTO totals (id, at, upto, shattered, bonked)
  SELECT 1, ?, COALESCE(MAX(rowid), 0), ${sum(['silicon', 'explosive', 'ricochet', 'sic', 'taiko'])}, ${sum(['bonked'])}
    FROM events WHERE rowid > COALESCE((SELECT upto FROM totals), 0)
  ON CONFLICT (id) DO UPDATE SET at = MAX(at, excluded.at), upto = excluded.upto, shattered = shattered + excluded.shattered, bonked = bonked + excluded.bonked WHERE excluded.upto > upto`).bind(at);
/** The number for a new event: above all that were ever counted, as SQLite alone would give those of the last events out again once they are deleted. */
export const NEXT = '1 + MAX(COALESCE((SELECT MAX(rowid) FROM events), 0), COALESCE((SELECT upto FROM totals), 0))';

/** Places taken on those days. */
const places = (days: string) => `COALESCE((SELECT SUM(n) FROM limits WHERE name IN ('events', 'players') AND limits.day ${days}), 0)`;
/** Units of what was accepted on those days, at most. */
const accepted = (days: string) => `${NEWEST} * ${places(days)}`;
/** How much is stored, at most: what the last upkeep found, and all that was accepted since. `limits` has what it found as `stored`, never below 0, and as `measured` how many places of that day are for what was already in it. */
const STORED = `WITH last AS (SELECT day, n FROM limits WHERE name = 'stored' ORDER BY day DESC LIMIT 1), since AS (SELECT COALESCE((SELECT day FROM last), 0) AS day)
  SELECT day, COALESCE((SELECT n FROM last), 0) + ${accepted('>= since.day')}
    - ${NEWEST} * COALESCE((SELECT n FROM limits WHERE name = 'measured' AND limits.day = since.day), 0) AS stored FROM since`;
export async function stored(db: Database) {
  const [{ results: [now] }] = await run(db, [db.prepare(STORED)]);
  return now as { day: number; stored: number };
}

/** Whether there is room for more. The first request of a day does the upkeep, and only that one, so that it is never done twice; if it fails, the next day has to do. */
export async function hasRoom(db: Database, now: number) {
  let last = await stored(db);
  if (last.day < Math.floor(now / DAY) && await takePlace(db, 'upkeep', 1)) {
    await upkeep(db, now).catch((e) => console.error('upkeep', e));
    last = await stored(db);
  }
  return last.stored < FULL;
}

const QUEUE = `SELECT id FROM players WHERE erased IS NOT NULL ORDER BY erased LIMIT ${WAITING[1]}`;
/** Deletes what is due, as much as one day may, and measures what is left. */
async function upkeep(db: Database, now: number) {
  const today = Math.floor(now / DAY), old = (today - KEPT) * DAY;
  const indexing = await addIndex(db);
  const oldest = `SELECT rowid FROM events ORDER BY rowid LIMIT ${OLD[0]}`;
  const [{ results: [due] }] = await run(db, [db.prepare(`SELECT (SELECT COUNT(*) FROM (${QUEUE})) + (SELECT COUNT(*) FROM (SELECT 1 FROM events WHERE player IN (${QUEUE}) LIMIT ${WAITING[0]}))
    + (SELECT COUNT(*) FROM events WHERE rowid IN (${oldest}) AND at < ?1) + (SELECT COUNT(*) FROM (SELECT 1 FROM players WHERE last < ?1 LIMIT ${OLD[1]})) AS n`).bind(old)]);
  const deleting = Math.ceil(Number(due.n) / 2), may = !due.n || await takePlace(db, 'events', DAILY, deleting);
  await run(db, [
    addUp(db, 0),
    ...(due.n && may ? [
      db.prepare(`DELETE FROM events WHERE rowid IN (SELECT rowid FROM events WHERE player IN (${QUEUE}) LIMIT ${WAITING[0]})`),
      db.prepare(`DELETE FROM players WHERE id IN (${QUEUE}) AND (id IN (SELECT player FROM events)) IS NOT TRUE`),
      db.prepare(`DELETE FROM events WHERE rowid IN (${oldest}) AND at < ?`).bind(old),
      // Only when their events are gone.
      db.prepare(`DELETE FROM players WHERE id IN (SELECT id FROM players WHERE last < ?1 LIMIT ${OLD[1]}) AND NOT EXISTS (SELECT 1 FROM (SELECT at FROM events ORDER BY rowid LIMIT 1) WHERE at < ?1)`).bind(old),
    ] : []),
    // The bytes are those of the texts, and about what a row and its index need besides.
    // `measured` are the places of today that `stored` must not add again: those taken by this upkeep, and those of today's events and players that are there. A request that has its places but has not stored its event yet is not among them, so it still counts.
    db.prepare(`WITH found AS MATERIALIZED (SELECT * FROM
      (SELECT COUNT(*) AS events, COALESCE(SUM(IIF(name IN ('run', 'lot', 'share', 'error'), 2, 1)), 0) AS units, COALESCE(SUM(octet_length(data)), 0) AS texts, COALESCE(SUM(at >= ?2), 0) AS sent FROM events),
      (SELECT COUNT(*) AS players, COALESCE(SUM(octet_length(badges) + octet_length(upgrades)), 0) AS lists, COALESCE(SUM(first >= ?2), 0) AS came FROM players))
      INSERT INTO limits (name, day, n)
      SELECT 'stored', ?1, MAX(units, players * ${PLAYER}, (texts + 190 * events + lists + 200 * players) / ${BYTES}) FROM found UNION ALL
      SELECT 'measured', ?1, MIN(?3 + sent + came, ${places('= ?1')}) FROM found WHERE true ON CONFLICT DO NOTHING`).bind(today, today * DAY, indexing + (due.n && may ? deleting : 0)),
  ]);
}

/** The index of the events: by player, to erase one without reading all events, and then by day, for the statistics. For a table with events in it, it costs a written row each, so it takes their places, and returns how many. Until it is there, everything works without it. */
async function addIndex(db: Database) {
  const [there] = await run(db, [db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'events_player'")]);
  if (there.results.length) return 0;
  const [{ results: [{ n }] }] = await run(db, [db.prepare('SELECT COUNT(*) AS n FROM events')]);
  const cost = Math.ceil(Number(n) / 4);
  if (cost && !await takePlace(db, 'events', DAILY, cost)) {
    console.error('upkeep: too many events for an index today', n);
    return 0;
  }
  await run(db, [db.prepare(`CREATE INDEX IF NOT EXISTS events_player ON events (player, at / ${DAY})`)]);
  return cost;
}

/** Erases a player: always gone from the statistics at once, and deleted at once too as long as the day has rows left for that. What remains is deleted by the next upkeeps, those who have waited longest first. An unknown player costs one read row. */
export async function erase(db: Database, player: string, now: number) {
  const [{ results: [known] }] = await run(db, [db.prepare('SELECT erased FROM players WHERE id = ?').bind(player)]);
  if (!known) return;
  if (!known.erased) await run(db, [db.prepare('UPDATE players SET erased = ? WHERE id = ? AND erased IS NULL').bind(now, player)]);
  await hasRoom(db, now);
  const [{ results: [today] }] = await run(db, [db.prepare("SELECT n FROM limits WHERE name = 'erase' AND day = ?").bind(Math.floor(now / DAY))]);
  // The player and the counts are two more.
  const left = ERASED - Number(today?.n ?? 0) - 2;
  if (left <= 0) return;
  const mine = 'FROM events INDEXED BY events_player WHERE player = ?';
  try {
    const [{ results: [{ n }] }] = await run(db, [db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 ${mine} LIMIT ?)`).bind(player, left)]);
    if (!await takePlace(db, 'erase', ERASED, Number(n) + 2)) return;
    await run(db, [
      addUp(db, 0),
      db.prepare(`DELETE FROM events WHERE rowid IN (SELECT rowid ${mine} LIMIT ?)`).bind(player, n),
      db.prepare(`DELETE FROM players WHERE id = ? AND NOT EXISTS (SELECT 1 ${mine})`).bind(player, player),
    ]);
  } catch (e) {
    if (!/no such index/.test(String(e))) throw e; // Then it has to wait, as all events would be read.
  }
}
