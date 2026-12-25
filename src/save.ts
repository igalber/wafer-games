import { TAKEN_BACK } from './badges';

/* What is synced between the devices of a player, how two copies of it are put together, and how it is encrypted.
   Touches neither the page nor the network; those are in sync.ts. */

/** What one device has added to the counters: RAM in GB, zombies bonked. */
export type Share = [ram: number, bonks: number];
/** Result first, then what else is shown of it. All start with the time, which also tells one from another; 0 for a best from before they were listed. */
export type RunRow = [at: number, score: number, wave: number, kills: number, ram: number, upgrades: number];
export type MarkRow = [at: number, value: number];
export interface Save {
  /** Goes up when the player starts over, so that no other device brings back what was erased. */
  era: number;
  /** The first era whose achievements still count: a fresh start keeps them, starting over does not. */
  since: number;
  /** Each device counts apart, and only up. So no device's part is lost or counted twice, whatever the order of the saves. */
  devices: Record<string, Share>;
  /** Ids of the unlocked nodes and of the earned achievements. */
  owned: string[];
  done: string[];
  /** What was bought for the storeroom, on top of the free first ones. */
  stock: Record<string, number>;
  score: number;
  metres: number;
  streak: number;
  /** The best runs and the newest ones, the best throws in metres, and the best streaks. */
  runs: RunRow[];
  throws: MarkRow[];
  streaks: MarkRow[];
  /** Each with the time it was changed; the later one counts. */
  settings: Record<string, [value: string | number | boolean, at: number]>;
}

/** Above anything that can be reached, times in milliseconds included, and low enough for sums to stay exact. */
const MOST = 1e14;
const amount = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.min(v, MOST) : 0);
const whole = (v: unknown) => Math.floor(amount(v));
const ids = (v: unknown) => [...new Set(Array.isArray(v) ? v : [])].filter((s): s is string => typeof s === 'string' && /^[a-z0-9-]{1,24}$/.test(s)).sort();
const entries = (v: unknown, key: RegExp) => Object.entries(Object(v) as Record<string, unknown>).filter(([k]) => key.test(k)).sort(([a], [b]) => (a < b ? -1 : 1));

/** How many of the best are listed, and how many of the newest runs go along. A save must stay below what the server takes; see DATA in functions/api/save.ts. */
export const TOP = 10, NEWEST = 15;
/** Rows of so many numbers, oldest first. Of those with the same time only the better one: a streak grows. */
function rows<T extends number[]>(v: unknown, length: T['length']) {
  const all = new Map<number, T>();
  for (const row of Array.isArray(v) ? v : []) {
    if (!Array.isArray(row)) continue;
    const r = Array.from({ length }, (_, i) => (i === 1 ? amount : whole)(row[i])) as T, other = all.get(r[0]);
    if (!other || r[1] > other[1] || (r[1] === other[1] && String(r) > String(other))) all.set(r[0], r);
  }
  return [...all.values()].sort((a, b) => a[0] - b[0]);
}
const best = <T extends number[]>(all: T[]) => [...all].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, TOP);
/** The runs that go into a save. */
function pick(all: RunRow[]) {
  const kept = new Set([...best(all), ...all.slice(-NEWEST)]);
  return all.filter((r) => kept.has(r));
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
export const renew = (s: Save) => (s.era >= FRESH_ERA ? s : clean({
  era: FRESH_ERA, since: s.since, done: keepDone(s.done, s.owned.length), settings: s.settings, metres: s.metres, streak: s.streak, throws: s.throws, streaks: s.streaks,
}));

/** Whoever has a link can put anything into the save, so nothing in it is taken as it is. Also puts everything in a fixed order, so that equal saves look the same as text. `every`: with all runs, as only a device keeps them. */
export function clean(v: unknown, every = false): Save {
  const s = Object(v) as Record<string, unknown>, era = whole(s.era), runs = rows<RunRow>(s.runs, 6);
  return {
    // Saved by a version that did not know it: only its own achievements.
    era, since: typeof s.since === 'number' ? Math.min(whole(s.since), era) : era,
    devices: Object.fromEntries(entries(s.devices, /^d[a-z0-9]{1,12}$/).map(([id, n]) => {
      const of = Array.isArray(n) ? n : [];
      return [id, [whole(of[0]), whole(of[1])] satisfies Share];
    })),
    owned: ids(s.owned), done: ids(s.done),
    stock: Object.fromEntries(entries(s.stock, /^[a-z]{1,16}$/).flatMap(([id, n]) => (whole(n) ? [[id, Math.min(whole(n), 99)]] : []))),
    score: whole(s.score), metres: amount(s.metres), streak: whole(s.streak),
    runs: every ? runs : pick(runs), throws: best(rows<MarkRow>(s.throws, 2)), streaks: best(rows<MarkRow>(s.streaks, 2)),
    settings: Object.fromEntries(entries(s.settings, /^[a-zA-Z]{1,20}$/).flatMap(([key, pair]) => {
      const [value, at] = Array.isArray(pair) ? pair : [];
      const fits = typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && value.length <= 64);
      return fits ? [[key, [value, whole(at)]]] : [];
    })),
  };
}

/** All devices together. */
export const total = (devices: Save['devices']) => Object.values(devices).reduce<Share>((sum, n) => [sum[0] + n[0], sum[1] + n[1]], [0, 0]);

function union<T>(a: Record<string, T>, b: Record<string, T>, better: (x: T, y: T) => T) {
  const all = { ...a };
  for (const [k, v] of Object.entries(b)) all[k] = Object.hasOwn(a, k) ? better(a[k], v) : v;
  return all;
}
/** The same whichever comes first and however often, so devices end up level in the end. */
export function merge(a: Save, b: Save): Save {
  const settings = union(a.settings, b.settings, (x, y) => (x[1] !== y[1] ? (x[1] > y[1] ? x : y) : String(x[0]) > String(y[0]) ? x : y));
  if (a.era !== b.era) {
    const [last, before] = a.era > b.era ? [a, b] : [b, a];
    return clean({ ...last, done: before.era >= last.since ? [...last.done, ...before.done] : last.done, settings });
  }
  return clean({
    era: a.era, since: Math.min(a.since, b.since),
    devices: union(a.devices, b.devices, (x, y) => x.map((n, i) => Math.max(n, y[i])) as Share),
    owned: [...a.owned, ...b.owned], done: [...a.done, ...b.done], stock: union(a.stock, b.stock, Math.max),
    score: Math.max(a.score, b.score), metres: Math.max(a.metres, b.metres), streak: Math.max(a.streak, b.streak),
    runs: [...a.runs, ...b.runs], throws: [...a.throws, ...b.throws], streaks: [...a.streaks, ...b.streaks],
    settings,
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
export async function seal({ cipher }: Keys, save: Save) {
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cipher, new TextEncoder().encode(JSON.stringify(save))));
  const all = new Uint8Array(IV + data.length);
  all.set(iv);
  all.set(data, IV);
  return toText(all);
}
/** Fails if it was made with another key, or changed since. */
export async function unseal({ cipher }: Keys, text: string) {
  const all = toBytes(text);
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, IV) }, cipher, all.subarray(IV));
  return clean(JSON.parse(new TextDecoder().decode(data)));
}
