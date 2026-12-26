import { STOCK, STOCK_IDS, type StockId, type TrackId, WEB, type WebNode } from './balance';
import { type Effect, isEffect } from './cheats';
import type { Save } from './save';
import { drop, keep, look, SAVED } from './storage';

/** What carries over between runs. Points are RAM, counted in GB. */
const KEY = SAVED.progress.name, CHEAT = SAVED.cheat.name;
export const nodes: WebNode[] = [];
const parents = new Map<WebNode, WebNode>();
(function collect(n: WebNode) {
  nodes.push(n);
  for (const c of n.next) {
    parents.set(c, n);
    collect(c);
  }
})(WEB);

type Stock = Partial<Record<StockId, number>>;
/** What is saved. Another tab of the game may add to it at any time, so `load` comes before each use. `stock`: FOUPs and supplies bought on top of the free first ones. */
let bank = { ram: 0, owned: new Set<WebNode>(), stock: {} as Stock };
/** All fields as they were read, and the upgrades among them that this version does not know. A later one may have saved them in another tab, so they stay. */
let rest: Record<string, any> = {}, unknown: string[] = [];
/** The upgrades and the storeroom that count on this page. They follow what is saved only between runs; see `renew`. */
let { owned, stock } = bank;
/** The cheats that are on. With any of them nothing that is reached is kept: no RAM, achievements or records. What was saved stays as it is. */
let cheats: Effect[] = [];

/** Whoever has a node keeps it, even when what leads to it is missing: the web has been rearranged since it was bought. */
const own = (ids: unknown[]) => new Set(nodes.filter((n) => ids.includes(n.id)));
const whole = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0);
function store(from: unknown): Stock {
  const all = Object(from) as Record<string, unknown>;
  return Object.fromEntries(STOCK_IDS.flatMap((id) => {
    const n = Math.min(whole(all[id]), STOCK[id].most.at(-1)! - 1);
    return n ? [[id, n]] : [];
  }));
}
/** What the unlocked nodes and the storeroom have cost. */
const spent = () => [...bank.owned].reduce((sum, n) => sum + n.price, STOCK_IDS.reduce((sum, id) => sum + (bank.stock[id] ?? 0) * STOCK[id].price, 0));
const load = () => look(KEY, (saved) => {
  const ids: unknown[] = Array.isArray(saved.owned) ? saved.owned : [];
  rest = saved;
  unknown = ids.filter((id): id is string => typeof id === 'string' && !nodes.some((n) => n.id === id));
  bank = { ram: whole(saved.ram), owned: own(ids), stock: store(saved.stock) };
});
/** How much of a counter has come from the other devices of the sync link in which this one has that id. It is saved in the same item as the counter: two items never reach another tab at the same time,
    and one that knew only half of it would count too much or too little as its own. */
export type Others = [device: string, amount: number];
/** What this device has added to a counter itself. `otherwise`: what the others have, if that is not saved with it. */
export const share = (all: number, others: unknown, device: string, otherwise: number) => all - (Array.isArray(others) && others[0] === device ? whole(others[1]) : otherwise);
const save = () => keep(KEY, { ...rest, ram: bank.ram, owned: [...unknown, ...[...bank.owned].map((n) => n.id)], stock: { ...Object(rest.stock), ...bank.stock } });
/** From now on what is saved counts on this page. */
function use() {
  load();
  ({ owned, stock } = bank);
}
use();
try { cheats = (localStorage.getItem(CHEAT) ?? '').split(',').filter(isEffect); } catch { /* storage may be blocked */ }

/** Erases everything the player has reached: what is marked with `reset` in storage.ts. The page must be reloaded after it. */
export function wipe() {
  for (const { name, reset } of Object.values(SAVED)) {
    if (reset) drop(name);
  }
}

const all = () => cheats.includes('upgrades');
/** Whether this node or any after it is unlocked. */
const leads = (n: WebNode): boolean => owned.has(n) || n.next.some(leads);

export const progress = {
  /** What is saved, whether cheating or not, as are `bought`, `has`, `lifetime` and `stocked`. All others are about what counts on this page. */
  get ram() { load(); return bank.ram; },
  get bought() { load(); return [...bank.owned].map((n) => n.id); },
  has(track: TrackId) { load(); return [...bank.owned].some((n) => n.track === track); },
  /** All RAM ever earned: what is left, and what the unlocked nodes and the storeroom cost. */
  get lifetime() { load(); return bank.ram + spent(); },
  /** How much of it this device has earned itself, as `share` says. */
  share(device: string, others: number) { load(); return share(progress.lifetime, rest.others, device, others); },
  /** Lets the upgrades count that were bought in another tab, or on another device. Only between runs. */
  renew: use,
  /** Unlocked with RAM, whether cheating or not. */
  get count() { return owned.size; },
  get cheating() { return cheats.length > 0; },
  get cheats(): readonly Effect[] { return cheats; },
  /** Whether every upgrade counts as unlocked. */
  get unlocked() { return all(); },
  get immortal() { return cheats.includes('immortal'); },
  get firstWave() { return cheats.includes('wave20') ? 20 : cheats.includes('wave10') ? 10 : 1; },
  /** Adds a cheat to those that are on, or turns all of them off. There is only one first wave. */
  cheat(effect: Effect | null) {
    cheats = effect ? [...cheats.filter((c) => c !== effect && !(c.startsWith('wave') && effect.startsWith('wave'))), effect] : [];
    try {
      if (effect) localStorage.setItem(CHEAT, cheats.join());
      else localStorage.removeItem(CHEAT);
    } catch { /* storage may be blocked */ }
  },
  owns: (n: WebNode) => all() || owned.has(n),
  /** Unlocked nodes, the ones right after them, and those on the way to an unlocked one; the rest stays hidden. */
  visible: (n: WebNode) => all() || n === WEB || owned.has(parents.get(n)!) || leads(n),
  level: (track: TrackId) => (all() ? nodes : [...owned]).filter((n) => n.track === track).length,
  /** Banked at once, so leaving in the middle of a run loses nothing. */
  earn(gb: number) {
    if (cheats.length) return;
    load();
    bank.ram += gb;
    save();
  },
  /** Takes over what was reached on all devices together: the RAM ever earned, the unlocked nodes and the storeroom. Two devices may have spent the same RAM; that is let go. */
  adopt(lifetime: number, ids: string[], bought: Save['stock'], others?: Others) {
    load();
    // Not what only a later version knows: it is not in the price, and comes back with the sync.
    unknown = [];
    rest = { ...rest, stock: {}, others };
    bank = { ram: 0, owned: own(ids), stock: store(bought) };
    bank.ram = Math.max(0, lifetime - spent());
    save();
    use();
  },
  canBuy(n: WebNode) { return !this.owns(n) && this.visible(n) && n.price <= this.ram; },
  buy(n: WebNode) {
    use(); // Another tab may have spent the RAM.
    if (!this.canBuy(n)) return false;
    bank.ram -= n.price;
    bank.owned.add(n);
    save();
    return true;
  },
  /** How many of these can be owned by now. */
  quota: (id: StockId) => STOCK[id].most[progress.level(STOCK[id].quota)],
  /** How many there are at the start of a run: the free one and what was bought. With all upgrades the storeroom is full. */
  stock: (id: StockId) => (!progress.level(id) ? 0 : all() ? progress.quota(id) : 1 + (stock[id] ?? 0)),
  /** What was bought, for the sync. */
  get stocked() { load(); return { ...bank.stock }; },
  /** How many of a pack of `n` the quota and the RAM allow. */
  fits: (id: StockId, n: number) => (all() || !progress.level(id) ? 0 : Math.max(0, Math.min(n, progress.quota(id) - progress.stock(id), Math.floor(progress.ram / STOCK[id].price)))),
  /** Buys a pack, or as much of it as fits; returns how many. */
  restock(id: StockId, n: number) {
    use();
    const count = progress.fits(id, n);
    if (!count) return 0;
    bank.ram -= count * STOCK[id].price;
    bank.stock[id] = (bank.stock[id] ?? 0) + count;
    save();
    return count;
  },
};
export const gb = (n: number) => (n < 1024 ? `${n} GB` : `${(n / 1024).toFixed(1)} TB`);
