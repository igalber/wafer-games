import { STOCK, STOCK_IDS, type StockId, TRACKS, type TrackId, VETERAN, WEB, type WebNode } from './balance';
import type { Save } from './save';

/** What carries over between runs. Points are RAM, counted in GB. */
const KEY = 'wafer-games.progress', CHEAT = 'wafer-games.cheat';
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
/** Every upgrade counts as unlocked, and nothing that is reached is kept: no RAM, achievements or records. What was saved stays as it is. */
let cheating = false;

/** FOUPs and supplies bought on top of the free first ones. */
let stock: Partial<Record<StockId, number>> = {};
/** Had many upgrades already when the storeroom came, and may start afresh to play it from the beginning. */
let veteran = false;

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
  let saved: { ram?: unknown; owned?: unknown; levels?: Record<string, unknown>; stock?: unknown; veteran?: unknown } = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* blocked or damaged storage: start afresh */ }
  ram = whole(saved.ram);
  store(saved.stock);
  if (Array.isArray(saved.owned)) own(saved.owned);
  else if (saved.levels) {
    // Saved by the earlier tree, which had levels: give the RAM back to spend again.
    for (const track of Object.keys(TRACKS)) {
      for (const n of nodes.filter((o) => o.track === track).slice(0, whole(saved.levels[track]))) ram += n.price;
    }
    save();
  }
  veteran = saved.stock ? saved.veteran === true : owned.size >= VETERAN;
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ ram, owned: [...owned].map((n) => n.id), stock, ...(veteran && { veteran }) })); } catch { /* storage may be blocked */ }
}
load();
try { cheating = localStorage.getItem(CHEAT) !== null; } catch { /* storage may be blocked */ }

/** Everything the player has reached, but for the achievements if they are to stay. The options and the id for the statistics stay too. The page must be reloaded after it. */
export function wipe(keepAchievements = false) {
  for (const key of [KEY, CHEAT, ...(keepAchievements ? [] : ['wafer-games.achievements']), 'wafer-games.best-score', 'wafer-games.best', 'wafer-games.best-streak', 'wafer-games.scores']) {
    try { localStorage.removeItem(key); } catch { /* storage may be blocked */ }
  }
}

/** Whether this node or any after it is unlocked. */
const leads = (n: WebNode): boolean => owned.has(n) || n.next.some(leads);

export const progress = {
  get ram() { return ram; },
  /** Unlocked with RAM, whether cheating or not, as are `bought` and `lifetime`. */
  get count() { return owned.size; },
  get bought() { return [...owned].map((n) => n.id); },
  /** All RAM ever earned: what is left, and what the unlocked nodes and the storeroom cost. */
  get lifetime() { return [...owned].reduce((sum, n) => sum + n.price, ram + stocked()); },
  get veteran() { return veteran && !cheating; },
  get cheating() { return cheating; },
  cheat(on: boolean) {
    cheating = on;
    try {
      if (on) localStorage.setItem(CHEAT, '1');
      else localStorage.removeItem(CHEAT);
    } catch { /* storage may be blocked */ }
  },
  owns: (n: WebNode) => cheating || owned.has(n),
  /** Unlocked nodes, the ones right after them, and those on the way to an unlocked one; the rest stays hidden. */
  visible: (n: WebNode) => cheating || n === WEB || owned.has(parents.get(n)!) || leads(n),
  level: (track: TrackId) => (cheating ? nodes : [...owned]).filter((n) => n.track === track).length,
  /** Banked at once, so leaving in the middle of a run loses nothing. */
  earn(gb: number) {
    if (cheating) return;
    ram += gb;
    save();
  },
  /** Takes over what was reached on all devices together: the RAM ever earned, the unlocked nodes and the storeroom. Two devices may have spent the same RAM; that is let go. */
  adopt(lifetime: number, ids: string[], bought: Save['stock']) {
    owned.clear();
    own(ids);
    store(bought);
    if (owned.size < VETERAN) veteran = false; // Has started over on another device.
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
  /** How many there are at the start of a run: the free one and what was bought. While cheating the storeroom is full. */
  stock: (id: StockId) => (!progress.level(id) ? 0 : cheating ? progress.quota(id) : 1 + (stock[id] ?? 0)),
  /** What was bought, for the sync. */
  get stocked() { return { ...stock }; },
  /** How many of a pack of `n` the quota and the RAM allow. */
  fits: (id: StockId, n: number) => (cheating || !progress.level(id) ? 0 : Math.max(0, Math.min(n, progress.quota(id) - progress.stock(id), Math.floor(ram / STOCK[id].price)))),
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
