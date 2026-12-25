import { STOCK, STOCK_IDS, type StockId, type TrackId, WEB, type WebNode } from './balance';
import { type Effect, isEffect } from './cheats';
import type { Save } from './save';

/** What carries over between runs. Points are RAM, counted in GB. */
const KEY = 'wafer-games.progress-2', CHEAT = 'wafer-games.cheat';
export const nodes: WebNode[] = [];
const parents = new Map<WebNode, WebNode>();
(function collect(n: WebNode) {
  nodes.push(n);
  for (const c of n.next) {
    parents.set(c, n);
    collect(c);
  }
})(WEB);

const owned = new Set<WebNode>();
let ram = 0;
/** The cheats that are on. With any of them nothing that is reached is kept: no RAM, achievements or records. What was saved stays as it is. */
let cheats: Effect[] = [];

/** FOUPs and supplies bought on top of the free first ones. */
let stock: Partial<Record<StockId, number>> = {};

/** Whoever has a node keeps it, even when what leads to it is missing: the web has been rearranged since it was bought. */
function own(ids: unknown[]) {
  for (const n of nodes) if (ids.includes(n.id)) owned.add(n);
}
const whole = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0);
function store(from: unknown) {
  const all = Object(from) as Record<string, unknown>;
  stock = Object.fromEntries(STOCK_IDS.flatMap((id) => {
    const n = Math.min(whole(all[id]), STOCK[id].most.at(-1)! - 1);
    return n ? [[id, n]] : [];
  }));
}
/** What the storeroom has cost. */
const stocked = () => STOCK_IDS.reduce((sum, id) => sum + (stock[id] ?? 0) * STOCK[id].price, 0);
function load() {
  let saved: { ram?: unknown; owned?: unknown; stock?: unknown } = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* blocked or damaged storage: start afresh */ }
  ram = whole(saved.ram);
  store(saved.stock);
  if (Array.isArray(saved.owned)) own(saved.owned);
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ ram, owned: [...owned].map((n) => n.id), stock })); } catch { /* storage may be blocked */ }
}
load();
try { cheats = (localStorage.getItem(CHEAT) ?? '').split(',').filter(isEffect); } catch { /* storage may be blocked */ }

/** What the first release has left; see fresh.ts. */
const FIRST_KEYS = ['progress', 'achievements', 'best-score', 'scores'].map((key) => `wafer-games.${key}`);
/** Everything the player has reached, with the backup that sync.ts keeps of it. The options and the id for the statistics stay too. The page must be reloaded after it. */
export function wipe() {
  for (const key of [KEY, CHEAT, 'wafer-games.achievements-2', 'wafer-games.best-score-2', 'wafer-games.best', 'wafer-games.best-streak', 'wafer-games.scores-2', 'wafer-games.backup', ...FIRST_KEYS]) {
    try { localStorage.removeItem(key); } catch { /* storage may be blocked */ }
  }
}

const all = () => cheats.includes('upgrades');
/** Whether this node or any after it is unlocked. */
const leads = (n: WebNode): boolean => owned.has(n) || n.next.some(leads);

export const progress = {
  get ram() { return ram; },
  /** Unlocked with RAM, whether cheating or not, as are `bought` and `lifetime`. */
  get count() { return owned.size; },
  get bought() { return [...owned].map((n) => n.id); },
  /** All RAM ever earned: what is left, and what the unlocked nodes and the storeroom cost. */
  get lifetime() { return [...owned].reduce((sum, n) => sum + n.price, ram + stocked()); },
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
    ram += gb;
    save();
  },
  /** Takes over what was reached on all devices together: the RAM ever earned, the unlocked nodes and the storeroom. Two devices may have spent the same RAM; that is let go. */
  adopt(lifetime: number, ids: string[], bought: Save['stock']) {
    owned.clear();
    own(ids);
    store(bought);
    ram = 0;
    ram = Math.max(0, lifetime - this.lifetime);
    save();
  },
  canBuy(n: WebNode) { return !this.owns(n) && this.visible(n) && n.price <= ram; },
  buy(n: WebNode) {
    if (!this.canBuy(n)) return false;
    ram -= n.price;
    owned.add(n);
    save();
    return true;
  },
  /** How many of these can be owned by now. */
  quota: (id: StockId) => STOCK[id].most[progress.level(STOCK[id].quota)],
  /** How many there are at the start of a run: the free one and what was bought. With all upgrades the storeroom is full. */
  stock: (id: StockId) => (!progress.level(id) ? 0 : all() ? progress.quota(id) : 1 + (stock[id] ?? 0)),
  /** What was bought, for the sync. */
  get stocked() { return { ...stock }; },
  /** How many of a pack of `n` the quota and the RAM allow. */
  fits: (id: StockId, n: number) => (all() || !progress.level(id) ? 0 : Math.max(0, Math.min(n, progress.quota(id) - progress.stock(id), Math.floor(ram / STOCK[id].price)))),
  /** Buys a pack, or as much of it as fits; returns how many. */
  restock(id: StockId, n: number) {
    const count = progress.fits(id, n);
    if (!count) return 0;
    ram -= count * STOCK[id].price;
    stock[id] = (stock[id] ?? 0) + count;
    save();
    return count;
  },
};
export const gb = (n: number) => (n < 1024 ? `${n} GB` : `${(n / 1024).toFixed(1)} TB`);
