/* What the functions in api/ share. It handles no address itself, as it exports no onRequest. */

import { type BoardMode, type Entry, isNode, possible, quickest, RELEASE } from '../src/world';

/** The address of the game, as in `og:url`. Every deployment and preview stays online under an address of its own; those must not store or publish anything. */
export const SITE = 'https://wafer-games.pages.dev';
/** Keeps out other sites and other deployments, but not scripts, which can send any Origin. */
export const fromGame = (request: Request) => new URL(request.url).origin === SITE && request.headers.get('Origin') === SITE;

export const reply = (status: number, body: object) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

export const DAY = 86_400_000;

/** The key of a player on the World board. */
export const BOARD_KEY = /^[\w-]{22}$/;

/** The JSON object that was sent, or the answer to give when it is longer than `most` or no JSON. */
export async function readBody(request: Request, most: number): Promise<Record<string, unknown> | Response> {
  if (Number(request.headers.get('Content-Length')) > most) return reply(413, { error: 'too long' });
  try {
    const raw = await request.text();
    return raw.length > most ? reply(413, { error: 'too long' }) : Object(JSON.parse(raw));
  } catch {
    return reply(400, { error: 'bad request' });
  }
}

const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).join();
/** Whether the request has the owner's key. Compares hashes, so that the time it takes tells nothing about the key. */
export const isOwner = async (request: Request, key: string) => await hash(request.headers.get('Authorization') ?? '') === await hash(`Bearer ${key}`);

/* ---------- Tickets and receipts ---------- */

const signingKey = (secret: string, use: 'sign' | 'verify') => crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [use]);
/** A signature that only this server can make, as 64 hexadecimal digits. */
async function sign(secret: string, text: string) {
  const signature = await crypto.subtle.sign('HMAC', await signingKey(secret, 'sign'), new TextEncoder().encode(text));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function signed(secret: string, text: string, signature: string) {
  const bytes = Uint8Array.from(signature.match(/../g)!, (h) => parseInt(h, 16));
  return crypto.subtle.verify('HMAC', await signingKey(secret, 'verify'), bytes, new TextEncoder().encode(text));
}

/** What a ticket is good for: one mode, and one player of the World board. */
const about = (mode: string, player: string, at: number) => `${mode} ${player} ${at}`;
/** `at`, and a signature that only this server can make. Nothing is stored. */
export async function makeTicket(secret: string, mode: string, player: string, at: number) {
  return `${at}.${await sign(secret, about(mode, player, at))}`;
}
/** When the ticket was given out, or null if it was not, or for something else. */
export async function readTicket(secret: string, mode: string, player: string, ticket: unknown) {
  const [, time, signature] = /^(\d{13})\.([0-9a-f]{64})$/.exec(typeof ticket === 'string' ? ticket : '') ?? [];
  if (!time) return null;
  return await signed(secret, about(mode, player, Number(time)), signature) ? Number(time) : null;
}

/** A result that the server has accepted. began: when, in ms, or 0 if that is not known; seconds: how long after that it arrived, null without a ticket; unproven: from before there were tickets for everyone; node: a place in NODES, always 0 in Olympics. */
export interface Accepted { mode: BoardMode; entry: Entry; node: number; began: number; seconds: number | null; unproven: boolean }
/** How long a ticket is good for, in ms: a long run with pauses, or a result that could not be sent at once. */
const VALID = 2 * DAY;
/** What a ticket may have been late, in ms, because of a slow connection. */
const SLACK = 10_000;
/** Checks a result that comes with a ticket; returns why it is refused, if it is. The version from before there were nodes sends none, which is the first. */
export async function acceptResult(secret: string, player: string, { mode, entry, ticket, node = 0 }: { mode: BoardMode; entry: unknown; ticket: unknown; node?: unknown }): Promise<Accepted | string> {
  const now = Date.now();
  if (!isNode(node) || !possible(mode, entry, node)) return 'not possible';
  const began = await readTicket(secret, mode, player, ticket);
  if (began === null || now - began > VALID) return 'ticket';
  if (now - began + SLACK < quickest(mode, entry) * 1000) return 'too fast';
  return { mode, entry, node: mode === 'olympics' ? 0 : node, began, seconds: Math.max(0, Math.round((now - began) / 1000)), unproven: false };
}

/** How long a receipt is good for, in ms. */
const RECEIPT_VALID = 365 * DAY;
/** Starts with a word that is no mode, so that no ticket can pass for a receipt. */
const receiptOf = (player: string, payload: string) => `receipt ${player} ${payload}`;
/** A signed text that says what a player has reached, for the day when the player joins the World board. Nothing is stored. */
export async function makeReceipt(secret: string, player: string, { mode, entry, node, began, seconds, unproven }: Accepted) {
  const payload = JSON.stringify([mode, entry, node, began, seconds, unproven, Date.now(), RELEASE]);
  return `${payload}.${await sign(secret, receiptOf(player, payload))}`;
}
/** What the receipt says, or null if it was not given out by this server, or to someone else, or too long ago, or for the Zombie attack of another release. */
export async function readReceipt(secret: string, player: string, receipt: unknown): Promise<Accepted | null> {
  const [, payload, signature] = /^(\[.{1,200}\])\.([0-9a-f]{64})$/.exec(typeof receipt === 'string' ? receipt : '') ?? [];
  if (!payload || !await signed(secret, receiptOf(player, payload), signature)) return null;
  const [mode, entry, node, began, seconds, unproven, given, release] = JSON.parse(payload);
  if (Date.now() - given > RECEIPT_VALID || (mode !== 'olympics' && release !== RELEASE)) return null;
  return { mode, entry, node, began, seconds, unproven };
}

/* ---------- The D1 database ---------- */

interface Statement { bind(...values: unknown[]): Statement }
export interface Database {
  prepare(sql: string): Statement;
  /** Runs all of them in one transaction. */
  batch(statements: Statement[]): Promise<{ results: Record<string, unknown>[]; meta?: { rows_read?: number } }[]>;
}

const SCHEMA = [
  // What a player has reached, as of the last event. release is that of Zombie attack, and 0 for those who have not played since the first. erased is when a player asked to be erased, while there is still something left of them.
  `CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, first INTEGER, last INTEGER, country TEXT, touch INTEGER,
    badges TEXT, upgrades TEXT, score REAL, metres REAL, streak REAL, release INTEGER NOT NULL DEFAULT 0, erased INTEGER)`,
  // data is a JSON object, with what src/diagnostics.ts sends for that name. Its index is made by upkeep.ts, as that costs a written row for every event there is.
  'CREATE TABLE IF NOT EXISTS events (at INTEGER, player TEXT, name TEXT, mode TEXT, data TEXT)',
  // The answers of the statistics page, by days of the period; see api/diagnostics.ts.
  'CREATE TABLE IF NOT EXISTS answers (days INTEGER PRIMARY KEY, answer TEXT)',
  // What events up to that rowid add up to, for totals.ts; a single row. Never delete it: old events are gone, and cannot be counted again.
  'CREATE TABLE IF NOT EXISTS totals (id INTEGER PRIMARY KEY, at INTEGER, upto INTEGER, shattered INTEGER, bonked INTEGER)',
  // How much of something was accepted on a day (in UTC), from everyone together. `stored` is how much there was of the statistics; see upkeep.ts.
  'CREATE TABLE IF NOT EXISTS limits (name TEXT, day INTEGER, n INTEGER, PRIMARY KEY (name, day)) WITHOUT ROWID',
  // Encrypted saves; see api/save.ts. day is when it was last stored.
  'CREATE TABLE IF NOT EXISTS saves (id TEXT PRIMARY KEY, version INTEGER, day INTEGER, data TEXT) WITHOUT ROWID',
  // The World board; see api/board.ts. day is when the player last sent something, hidden is set by the owner, early is 1 or 2 for those who had come far in the first release.
  'CREATE TABLE IF NOT EXISTS board_players (id TEXT PRIMARY KEY, name TEXT, country TEXT, hidden INTEGER, day INTEGER, early INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID',
  // mode as `stored` in src/world.ts gives it. The best of a player in a week, and with week 0 the best of all time. value is the score, the seconds of a night, or the metres; wave the wave of a score, and the zombies bonked in a night. seconds is how long after its ticket it arrived, null for those without one or from before that was kept.
  // node is the technology node it was reached on, by its place in `NODES` of src/balance.ts, and always 0 in Olympics. unproven is 1 for a result from before there were tickets for everyone.
  // invalid is a value that the owner has struck out, or 0: the row is not shown while it holds that value, and what has replaced it still remembers it, so that it cannot come back.
  'CREATE TABLE IF NOT EXISTS board (player TEXT, mode TEXT, week INTEGER, value REAL, wave INTEGER, at INTEGER, seconds INTEGER, node INTEGER NOT NULL DEFAULT 0, unproven INTEGER NOT NULL DEFAULT 0, invalid REAL NOT NULL DEFAULT 0, PRIMARY KEY (player, mode, week)) WITHOUT ROWID',
  'CREATE INDEX IF NOT EXISTS board_order ON board (mode, week, value DESC)',
];

/** Columns that a table got later than the first players. */
const ADDED = ['ALTER TABLE board_players ADD COLUMN early INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE players ADD COLUMN release INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE players ADD COLUMN erased INTEGER', 'ALTER TABLE board ADD COLUMN seconds INTEGER',
  'ALTER TABLE board ADD COLUMN node INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE board ADD COLUMN unproven INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE board ADD COLUMN invalid REAL NOT NULL DEFAULT 0'];

/** Runs the statements, and creates the tables first if they are not there yet, or adds the columns that are missing. */
export async function run(db: Database, statements: Statement[]) {
  for (let tries = 0; ; tries++) {
    try {
      return await db.batch(statements);
    } catch (e) {
      if (tries === 2) throw e;
      if (/no such column|has no column/.test(String(e))) {
        for (const sql of ADDED) await db.batch([db.prepare(sql)]).catch((e) => {
          if (!/duplicate column|no such table/.test(String(e))) throw e; // Another request was faster, or the table is still to come, with the column.
        });
      } else if (String(e).includes('no such table')) await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
      else throw e;
    }
  }
}

/** Takes `places` of the `most` there are for `name` today; false when that many are not left. A single statement, so that requests at the same moment cannot take the same place. */
export async function takePlace(db: Database, name: string, most: number, places = 1) {
  const [taken] = await run(db, [db.prepare(`INSERT INTO limits (name, day, n) SELECT ?1, ?2, ?4 WHERE ?4 <= ?3
    ON CONFLICT (name, day) DO UPDATE SET n = n + ?4 WHERE n + ?4 <= ?3 RETURNING n`).bind(name, Math.floor(Date.now() / DAY), most, places)]);
  return taken.results.length > 0;
}
