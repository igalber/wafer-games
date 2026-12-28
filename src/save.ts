import { TAKEN_BACK } from './badges';
import { ROBOT, TRACKS } from './balance';

/* What is synced between the devices of a player, how two copies of it are put together, and how it is encrypted.
   Touches neither the page nor the network; those are in sync.ts. */

/** What one device has added to the counters: RAM in GB, zombies bonked. */
export type Share = [ram: number, bonks: number];
/** Result first, then what else is shown of it. All start with the time, which also tells one from another; 0 for a best from before they were listed. */
export type RunRow = [at: number, score: number, wave: number, kills: number, ram: number, upgrades: number];
export type MarkRow = [at: number, value: number];
/** The node on which a run or night was played is kept in one of its numbers, `upgrades` of a run and `kills` of a night, so that the rows stay as long as a version without nodes keeps them. Such a version shows the number as it is.
    From before the nodes there is only the count, which is the first node. */
export const PER_NODE = { run: 100, night: 100_000 };
export const withNode = (kind: keyof typeof PER_NODE, node: number, count: number) => node * PER_NODE[kind] + Math.min(count, PER_NODE[kind] - 1);
export const nodeAndCount = (kind: keyof typeof PER_NODE, packed: number) => ({ node: Math.floor(packed / PER_NODE[kind]), count: packed % PER_NODE[kind] });
export type NightRow = [at: number, seconds: number, kills: number];
/** A later version may add a field, or a setting: `clean` and `merge` keep those that they do not know, within limits (see `foreign`). Whatever is added inside another field gets lost on a device that does not know it. */
export interface Save {
  /** Goes up when the player starts over, so that no other device brings back what was erased; and when the player leaves a node, for the next one or the first, so that no other device brings back RAM or upgrades. */
  era: number;
  /** The first era whose records and achievements still count: leaving a node keeps them, as the fresh start kept the achievements; starting over does not. */
  since: number;
  /** Each device counts apart, and only up. So no device's part is lost or counted twice, whatever the order of the saves. */
  devices: Record<string, Share>;
  /** Ids of the unlocked upgrades, which also say on which technology node they are (`upgradeId`), and of the earned achievements. */
  owned: string[];
  done: string[];
  /** What was bought for the storeroom, on top of the free first ones, by `stockId`. */
  stock: Record<string, number>;
  score: number;
  metres: number;
  streak: number;
  /** The best runs and the newest ones, the best throws in metres, and the best streaks. */
  runs: RunRow[];
  throws: MarkRow[];
  streaks: MarkRow[];
  /** The longest Night Shifts, the best first. Missing while there are none, so that such a save is the same as before there were any. */
  nights?: NightRow[];
  /** The last wave that the player got to on this technology node; and from the first time on that the player has left one, the best level ever of each upgrade in ROBOT.
      Missing while neither is known. Before that the wave is only there once nodes are shown, as it follows from the runs. */
  path?: number[];
  /** Each with the time it was changed; the later one counts. */
  settings: Record<string, [value: string | number | boolean, at: number]>;
}

/** Above anything that can be reached, times in milliseconds included, and low enough for sums to stay exact. */
const MOST = 1e14;
const amount = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.min(v, MOST) : 0);
const whole = (v: unknown) => Math.floor(amount(v));
const ids = (v: unknown) => [...new Set(Array.isArray(v) ? v : [])].filter((s): s is string => typeof s === 'string' && /^[a-z0-9-]{1,24}$/.test(s)).sort();
const entries = (v: unknown, key: RegExp) => Object.entries(Object(v) as Record<string, unknown>).filter(([k]) => key.test(k)).sort(([a], [b]) => (a < b ? -1 : 1));

/** How many of the best are listed, and how many of the newest runs go along if there is room. */
export const TOP = 10, NEWEST = 15;
/** Rows of so many numbers, oldest first. Of those with the same time only the better one: a streak grows. `longest`: characters of a row, without the brackets. */
function rows<T extends number[]>(v: unknown, length: T['length'], longest = Infinity) {
  const all = new Map<number, T>();
  for (const row of Array.isArray(v) ? v : []) {
    if (!Array.isArray(row)) continue;
    const r = Array.from({ length }, (_, i) => (i === 1 ? amount : whole)(row[i])) as T, other = all.get(r[0]);
    if (String(r).length > longest) continue;
    if (!other || r[1] > other[1] || (r[1] === other[1] && String(r) > String(other))) all.set(r[0], r);
  }
  return [...all.values()].sort((a, b) => a[0] - b[0]);
}
const best = <T extends number[]>(all: T[], most = TOP) => [...all].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, most);
/** The longest nights come first, and of two that were as long the one with more zombies. */
export const byNight = (a: NightRow, b: NightRow) => b[1] - a[1] || b[2] - a[2] || a[0] - b[0];
/** The runs that go into a save, at most so many: the best ones first, then the newest. */
function pick(all: RunRow[], most: number) {
  const kept = new Set([...best(all, Math.min(most, TOP)), ...(most > TOP ? all.slice(TOP - most) : [])]);
  return all.filter((r) => kept.has(r));
}

/* ---------- Technology nodes ---------- */

/* All upgrades of a save are of one node, and the others in it do not count. They come from a version without nodes, which keeps the ids that it does not know, but sells its own at the prices of the first node.
   So the node needs no field of its own, which such a version could drop: on every node but the first a player owns KEPT from the start. */

/** How an upgrade is saved: as ever on the first node, then `n1-servo1` and so on. */
export const upgradeId = (id: string, node: number) => (node ? `n${node}-${id}` : id);
/** The same for the storeroom, where only letters are allowed: `nalaser`, `nblaser`. */
export const stockId = (id: string, node: number) => (node ? `n${String.fromCharCode(96 + node)}${id}` : id);
/** The node of these upgrades. */
export const nodeOf = (owned: string[]) => Math.max(0, ...owned.map((id) => Number(/^n(\d)-/.exec(id)?.[1] ?? 0)));
/** Those that count, as they are called on the first node. */
export function upgradesOf(owned: string[]) {
  const start = upgradeId('', nodeOf(owned));
  return owned.filter((id) => (start ? id.startsWith(start) : !id.includes('-'))).map((id) => id.slice(start.length));
}
/** The levels of the upgrades in ROBOT that these make. By the highest number, not by how many there are: so it does not matter whether two saves are put together before or after. */
export const levelsOf = (owned: string[]) => {
  const all = upgradesOf(owned);
  return ROBOT.map((track) => Math.max(0, ...all.map((id) => (id.replace(/\d+$/, '') === track ? Number(id.slice(track.length)) : 0))));
};
/** The larger one in each place. */
export const most = (a: readonly number[], b: readonly number[]) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => Math.max(a[i] ?? 0, b[i] ?? 0));
/** Of what the devices have added, only the zombies, which stay when the player leaves a node. */
export const withoutRam = (devices: Save['devices']): Save['devices'] => Object.fromEntries(Object.entries(devices).map(([id, [, bonks]]) => [id, [0, bonks]]));
/** The era after this one. It is a time, so two devices that begin one without knowing of each other do not get the same, and the later one counts. */
export const nextEra = (era: number) => Math.max(era + 1, Date.now());
const LAST = 999;
function pathOf(v: unknown) {
  const [wave = 0, ...levels] = (Array.isArray(v) ? v : []).map(whole), all = levels.length ? ROBOT.map((track, i) => Math.min(levels[i] ?? 0, TRACKS[track].gives.length)) : [];
  return wave || all.length ? [Math.min(wave, LAST), ...all] : [];
}

/* A save must always fit, so the more there is in it, the fewer runs go along; each device keeps its own anyway. All devices must leave out the same ones, whatever the order in which
   they put the saves together, or they would send them to each other for ever. So the room for runs only ever shrinks when something is added: it depends neither on the runs that are
   there nor on the unknown fields. Of the nights only their number counts, which never goes down. And what can also get shorter, such as a name, counts as much as the game can make of it. (More than that must have been put there by hand. It still
   fits, and the devices still end up level, as the room is the same for all once they agree on the rest.) */

/** Characters that the server takes (DATA in functions/api/save.ts), and how many bytes of text that is: 6 bits each, without the 28 bytes that the encryption adds. */
const SEALED = 5_000, ROOM = SEALED * 6 / 8 - 28;
/** The most that a run takes, with 25 digits after its time. A longer one is not from the game, and left out. */
const RUN = 46;
/** The same for a night: 12 digits after its time, which is far more than anyone can last. */
const NIGHT_ROW = 27, NIGHTS = ',"nights":[]'.length;
/** The most that `path` takes, counted whole as soon as it is there. */
const PATH = `,"path":${JSON.stringify([LAST, ...ROBOT.map(() => 9)])}`.length;
/** The most that the game puts into the fields that can also get shorter, with a little to spare for another setting. A test checks it with every setting there is. */
export const REST = 1_010;
/** The most that an unknown field may take, with its name. */
const FIELD = 160;
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

const named = (key: string) => /^[\w-]{1,24}$/.test(key) && !(key in Object.prototype);
/** Whether it is JSON, of so many levels, without names that mean something in JavaScript. */
const plain = (v: unknown, levels = 4): boolean => (v && typeof v === 'object'
  ? levels > 0 && Object.entries(v).every(([key, x]) => (Array.isArray(v) || named(key)) && plain(x, levels - 1))
  : v === null || typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v));
/** The fields that only a later version knows, to be passed on as they are, never used or shown. Each is kept whole or not at all, in the order of their names, for as long as there would be room for one of the full size.
    So whenever one is left out, those before it still show why, and all devices leave out the same ones here too. */
function foreign(s: Record<string, unknown>, known: Save, room: number) {
  const kept: Record<string, unknown> = {};
  let used = 0;
  for (const [name, v] of entries(s, /^[a-z]/i)) {
    if (Object.hasOwn(known, name) || !named(name) || !plain(v)) continue;
    const size = bytes({ [name]: v });
    if (size > FIELD || used + FIELD > room) continue;
    kept[name] = JSON.parse(JSON.stringify(v));
    used += size;
  }
  return kept;
}

/** The era in which the fresh start began, far above any from before it. The same on all devices, so that each can begin it by itself. */
export const FRESH_ERA = 1000;
/** How many upgrades the first release had. */
export const FIRST_UPGRADES = 55;
/** The achievements of those who owned so many of them, the best one last. */
export const honours = (upgrades: number) => [...(upgrades >= FIRST_UPGRADES * 0.3 ? ['early'] : []), ...(upgrades >= FIRST_UPGRADES * 0.8 ? ['cog'] : [])];
/** What is left of the achievements of a player who had so many upgrades. */
export const keepDone = (done: string[], upgrades: number) => [...new Set([...done.filter((id) => !TAKEN_BACK.includes(id)), ...honours(upgrades)])];
/** A save from the first release as it is in the second: nothing of Zombie attack is left. */
export const renew = (s: Save) => (s.era >= FRESH_ERA ? s : clean({ ...s, era: FRESH_ERA, done: keepDone(s.done, s.owned.length), devices: {}, owned: [], stock: {}, score: 0, runs: [] }));

/** Whoever has a link can put anything into the save, so nothing in it is taken as it is. Also puts everything in a fixed order, so that equal saves look the same as text, and leaves out what does not fit.
    `every`: with all runs, as only a device keeps them. */
export function clean(v: unknown, every = false): Save {
  const s = Object(v) as Record<string, unknown>, era = whole(s.era);
  const known: Save = {
    // Saved by a version that did not know it: only its own achievements.
    era, since: typeof s.since === 'number' ? Math.min(whole(s.since), era) : era,
    // One that has added nothing is as good as one that is not there: it comes back with its first GB.
    devices: Object.fromEntries(entries(s.devices, /^d[a-z0-9]{1,12}$/).flatMap(([id, n]) => {
      const of = Array.isArray(n) ? n : [], share: Share = [whole(of[0]), whole(of[1])];
      return share.some(Boolean) ? [[id, share]] : [];
    })),
    owned: ids(s.owned), done: ids(s.done),
    stock: Object.fromEntries(entries(s.stock, /^[a-z]{1,16}$/).flatMap(([id, n]) => (whole(n) ? [[id, Math.min(whole(n), 99)]] : []))),
    score: whole(s.score), metres: amount(s.metres), streak: whole(s.streak),
    runs: [], throws: best(rows<MarkRow>(s.throws, 2)), streaks: best(rows<MarkRow>(s.streaks, 2)),
    settings: Object.fromEntries(entries(s.settings, /^[a-zA-Z]{1,20}$/).flatMap(([key, pair]) => {
      const [value, at] = Array.isArray(pair) ? pair : [];
      const fits = typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && value.length <= 64);
      return fits ? [[key, [value, whole(at)]]] : [];
    })),
  };
  const { devices, owned, done, stock, ...rest } = known, nights = rows<NightRow>(s.nights, 3, NIGHT_ROW).filter((n) => n[1]).sort(byNight).slice(0, TOP), path = pathOf(s.path);
  const room = ROOM - bytes({ devices, owned, done, stock }) - Math.max(REST, bytes(rest)) - (nights.length && NIGHTS + nights.length * (NIGHT_ROW + 1)) - (path.length && PATH);
  known.runs = every ? rows(s.runs, 6) : pick(rows(s.runs, 6, RUN - 3), Math.min(TOP + NEWEST, Math.max(0, Math.floor(room / RUN))));
  return { ...known, ...(nights.length && { nights }), ...(path.length && { path }), ...foreign(s, { ...known, nights, path }, room - (TOP + NEWEST) * RUN) }; // Never in the place of a run, so what is known does not depend on what is not.
}

/** All devices together. */
export const total = (devices: Save['devices']) => Object.values(devices).reduce<Share>((sum, n) => [sum[0] + n[0], sum[1] + n[1]], [0, 0]);

function union<T>(a: Record<string, T>, b: Record<string, T>, better: (x: T, y: T) => T) {
  const all = { ...a };
  for (const [k, v] of Object.entries(b)) all[k] = Object.hasOwn(a, k) ? better(a[k], v) : v;
  return all;
}
/** What a player keeps on every node. */
const records = (a: Save, b: Save) => ({
  done: [...a.done, ...b.done], score: Math.max(a.score, b.score), metres: Math.max(a.metres, b.metres), streak: Math.max(a.streak, b.streak),
  runs: [...a.runs, ...b.runs], throws: [...a.throws, ...b.throws], streaks: [...a.streaks, ...b.streaks], nights: [...a.nights ?? [], ...b.nights ?? []],
});
/** The same whichever comes first and however often, so devices end up level in the end. */
export function merge(a: Save, b: Save): Save {
  const settings = union(a.settings, b.settings, (x, y) => {
    const [v, w] = x[1] === y[1] ? [String(x[0]), String(y[0])] : [x[1], y[1]];
    return v === w ? (typeof x[0] > typeof y[0] ? x : y) : v > w ? x : y; // Of true and 'true', always the same one.
  });
  if (a.era !== b.era) {
    const [last, before] = a.era > b.era ? [a, b] : [b, a];
    // The player has left a node: what belongs to it is only in the later one, and all else goes on. Before FRESH_ERA, and in the first release after it, only the achievements did.
    if (last.era > FRESH_ERA && before.era >= last.since) return clean({
      ...last, ...records(a, b), settings,
      devices: union<Share>(withoutRam(before.devices), last.devices, (x, y) => [y[0], Math.max(x[1], y[1])]),
      path: most([last.path?.[0] ?? 0, ...levelsOf(before.owned)], most([0, ...before.path?.slice(1) ?? []], last.path ?? [])),
    });
    return clean({ ...last, done: before.era >= last.since ? [...last.done, ...before.done] : last.done, settings });
  }
  return clean({
    // This is for the unknown fields, where the longer text wins; the known ones follow.
    ...union<unknown>({ ...a }, { ...b }, (x, y) => (bytes(x) - bytes(y) || (JSON.stringify(x) > JSON.stringify(y) ? 1 : -1)) > 0 ? x : y),
    era: a.era, since: Math.min(a.since, b.since),
    devices: union(a.devices, b.devices, (x, y) => x.map((n, i) => Math.max(n, y[i])) as Share),
    owned: [...a.owned, ...b.owned], stock: union(a.stock, b.stock, Math.max), path: most(a.path ?? [], b.path ?? []),
    ...records(a, b), settings,
  });
}
/** How much was reached in all three modes, roughly: tells the richer of two saves. 0 when nothing was. */
export const worth = (s: Save) => total(s.devices)[0] + 100 * s.done.length + s.metres + s.streak;
export const same = (a: Save, b: Save) => JSON.stringify(a) === JSON.stringify(b);

/* ---------- The link and its key ---------- */

const toText = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const toBytes = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

/** 128 random bits: nobody can guess them. */
export const newKey = () => toText(crypto.getRandomValues(new Uint8Array(16)));
export const newDevice = () => `d${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join('')}`;

/** The key goes after the #, which browsers never send to a server. */
export const linkTo = (site: string, key: string) => `${site}#sync=${key}`;
export const keyIn = (hash: string) => /^#sync=([\w-]{22})$/.exec(hash)?.[1] ?? null;

export interface Keys { id: string; cipher: CryptoKey }
/** The server is told only the id. Neither the key nor the cipher can be worked out from it. */
export async function keysOf(key: string): Promise<Keys> {
  const root = await crypto.subtle.importKey('raw', toBytes(key), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const how = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: new TextEncoder().encode(`wafer-games ${info}`) });
  return {
    id: toText(new Uint8Array(await crypto.subtle.deriveBits(how('id'), root, 128))),
    cipher: await crypto.subtle.deriveKey(how('save'), root, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  };
}

const IV = 12;
/** Fails with a RangeError if the save is more than the server takes. That needs some fifty devices which have all added something, as everything else that is large is left out before. */
export async function seal({ cipher }: Keys, save: Save) {
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cipher, new TextEncoder().encode(JSON.stringify(save))));
  const all = new Uint8Array(IV + data.length);
  all.set(iv);
  all.set(data, IV);
  const text = toText(all);
  if (text.length > SEALED) throw new RangeError('save too large');
  return text;
}
/** Fails if it was made with another key, or changed since. */
export async function unseal({ cipher }: Keys, text: string) {
  const all = toBytes(text);
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, IV) }, cipher, all.subarray(IV));
  return clean(JSON.parse(new TextDecoder().decode(data)));
}
