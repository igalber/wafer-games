/* What is synced between the devices of a player, how two copies of it are put together, and how it is encrypted.
   Touches neither the page nor the network; those are in sync.ts. */

/** What one device has added to the counters: RAM in GB, zombies bonked, wafers shattered. */
export type Share = [ram: number, bonks: number, shattered: number];
export interface Save {
  /** Goes up when the player starts over, so that no other device brings back what was erased. */
  era: number;
  /** Each device counts apart, and only up. So no device's part is lost or counted twice, whatever the order of the saves. */
  devices: Record<string, Share>;
  /** Ids of the unlocked nodes and of the earned achievements. */
  owned: string[];
  done: string[];
  score: number;
  metres: number;
  streak: number;
  /** Each with the time it was changed; the later one counts. */
  settings: Record<string, [value: string | number | boolean, at: number]>;
}

/** Above anything that can be reached, times in milliseconds included, and low enough for sums to stay exact. */
const MOST = 1e14;
const amount = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.min(v, MOST) : 0);
const whole = (v: unknown) => Math.floor(amount(v));
const ids = (v: unknown) => [...new Set(Array.isArray(v) ? v : [])].filter((s): s is string => typeof s === 'string' && /^[a-z0-9-]{1,24}$/.test(s)).sort();
const entries = (v: unknown, key: RegExp) => Object.entries(Object(v) as Record<string, unknown>).filter(([k]) => key.test(k)).sort(([a], [b]) => (a < b ? -1 : 1));

/** Whoever has a link can put anything into the save, so nothing in it is taken as it is. Also puts everything in a fixed order, so that equal saves look the same as text. */
export function clean(v: unknown): Save {
  const s = Object(v) as Record<string, unknown>;
  return {
    era: whole(s.era),
    devices: Object.fromEntries(entries(s.devices, /^d[a-z0-9]{1,12}$/).map(([id, n]) => {
      const of = Array.isArray(n) ? n : [];
      return [id, [whole(of[0]), whole(of[1]), whole(of[2])] satisfies Share];
    })),
    owned: ids(s.owned), done: ids(s.done),
    score: whole(s.score), metres: amount(s.metres), streak: whole(s.streak),
    settings: Object.fromEntries(entries(s.settings, /^[a-zA-Z]{1,20}$/).flatMap(([key, pair]) => {
      const [value, at] = Array.isArray(pair) ? pair : [];
      const fits = typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && value.length <= 64);
      return fits ? [[key, [value, whole(at)]]] : [];
    })),
  };
}

/** All devices together. */
export const total = (devices: Save['devices']) => Object.values(devices).reduce<Share>((sum, n) => [sum[0] + n[0], sum[1] + n[1], sum[2] + n[2]], [0, 0, 0]);

function union<T>(a: Record<string, T>, b: Record<string, T>, better: (x: T, y: T) => T) {
  const all = { ...a };
  for (const [k, v] of Object.entries(b)) all[k] = Object.hasOwn(a, k) ? better(a[k], v) : v;
  return all;
}
/** The same whichever comes first and however often, so devices end up level in the end. */
export function merge(a: Save, b: Save): Save {
  const settings = union(a.settings, b.settings, (x, y) => (x[1] !== y[1] ? (x[1] > y[1] ? x : y) : String(x[0]) > String(y[0]) ? x : y));
  if (a.era !== b.era) return clean({ ...(a.era > b.era ? a : b), settings });
  return clean({
    era: a.era,
    devices: union(a.devices, b.devices, (x, y) => x.map((n, i) => Math.max(n, y[i])) as Share),
    owned: [...a.owned, ...b.owned], done: [...a.done, ...b.done],
    score: Math.max(a.score, b.score), metres: Math.max(a.metres, b.metres), streak: Math.max(a.streak, b.streak),
    settings,
  });
}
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
