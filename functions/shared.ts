/* What the functions in api/ share. It handles no address itself, as it exports no onRequest. */

/** The address of the game, as in `og:url`. Every deployment and preview stays online under an address of its own; those must not store or publish anything. */
export const SITE = 'https://wafer-games.pages.dev';
/** Keeps out other sites and other deployments, but not scripts, which can send any Origin. */
export const fromGame = (request: Request) => new URL(request.url).origin === SITE && request.headers.get('Origin') === SITE;

export const reply = (status: number, body: object) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

export const DAY = 86_400_000;

/* ---------- The D1 database ---------- */

interface Statement { bind(...values: unknown[]): Statement }
export interface Database {
  prepare(sql: string): Statement;
  /** Runs all of them in one transaction. */
  batch(statements: Statement[]): Promise<{ results: Record<string, unknown>[] }[]>;
}

const SCHEMA = [
  // What a player has reached, as of the last event.
  `CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, first INTEGER, last INTEGER, country TEXT, touch INTEGER,
    badges TEXT, upgrades TEXT, score REAL, metres REAL, streak REAL)`,
  // data is a JSON object, with what src/diagnostics.ts sends for that name.
  'CREATE TABLE IF NOT EXISTS events (at INTEGER, player TEXT, name TEXT, mode TEXT, data TEXT)',
  // What events up to that rowid add up to, for totals.ts; a single row. Delete it to have everything counted again.
  'CREATE TABLE IF NOT EXISTS totals (id INTEGER PRIMARY KEY, at INTEGER, upto INTEGER, shattered INTEGER, bonked INTEGER)',
  // How much of something was accepted on a day (in UTC), from everyone together.
  'CREATE TABLE IF NOT EXISTS limits (name TEXT, day INTEGER, n INTEGER, PRIMARY KEY (name, day)) WITHOUT ROWID',
  // Encrypted saves; see api/save.ts. day is when it was last stored.
  'CREATE TABLE IF NOT EXISTS saves (id TEXT PRIMARY KEY, version INTEGER, day INTEGER, data TEXT) WITHOUT ROWID',
];

/** Runs the statements, and creates the tables first if they are not there yet. */
export async function run(db: Database, statements: Statement[]) {
  try {
    return await db.batch(statements);
  } catch (e) {
    if (!String(e).includes('no such table')) throw e;
    await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    return db.batch(statements);
  }
}

/** Takes one of the `most` places there are for `name` today; false when none is left. A single statement, so that requests at the same moment cannot take the same place. */
export async function takePlace(db: Database, name: string, most: number) {
  const [taken] = await run(db, [db.prepare(`INSERT INTO limits (name, day, n) VALUES (?1, ?2, 1)
    ON CONFLICT (name, day) DO UPDATE SET n = n + 1 WHERE n < ?3 RETURNING n`).bind(name, Math.floor(Date.now() / DAY), most)]);
  return taken.results.length > 0;
}
