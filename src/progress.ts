import { TRACKS, type TrackId, WEB, type WebNode } from './balance';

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

/** Parents come first in nodes, so nothing is owned without what leads to it. */
function own(ids: unknown[]) {
  for (const n of nodes) if (ids.includes(n.id) && (n === WEB || owned.has(parents.get(n)!))) owned.add(n);
}
function load() {
  let saved: { ram?: unknown; owned?: unknown; levels?: Record<string, unknown> } = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* blocked or damaged storage: start afresh */ }
  const whole = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0);
  ram = whole(saved.ram);
  if (Array.isArray(saved.owned)) own(saved.owned);
  else if (saved.levels) {
    // Saved by the earlier tree, which had levels: give the RAM back to spend again.
    for (const track of Object.keys(TRACKS)) {
      for (const n of nodes.filter((o) => o.track === track).slice(0, whole(saved.levels[track]))) ram += n.price;
    }
    save();
  }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ ram, owned: [...owned].map((n) => n.id) })); } catch { /* storage may be blocked */ }
}
load();
try { cheating = localStorage.getItem(CHEAT) !== null; } catch { /* storage may be blocked */ }

/** Everything the player has reached. The options and the id for the statistics stay. The page must be reloaded after it. */
export function wipe() {
  for (const key of [KEY, CHEAT, 'wafer-games.achievements', 'wafer-games.best-score', 'wafer-games.best', 'wafer-games.best-streak', 'wafer-games.scores']) {
    try { localStorage.removeItem(key); } catch { /* storage may be blocked */ }
  }
}

export const progress = {
  get ram() { return ram; },
  /** Unlocked with RAM, whether cheating or not, as are `bought` and `lifetime`. */
  get count() { return owned.size; },
  get bought() { return [...owned].map((n) => n.id); },
  /** All RAM ever earned: what is left, and what the unlocked nodes cost. */
  get lifetime() { return [...owned].reduce((sum, n) => sum + n.price, ram); },
  get cheating() { return cheating; },
  cheat(on: boolean) {
    cheating = on;
    try {
      if (on) localStorage.setItem(CHEAT, '1');
      else localStorage.removeItem(CHEAT);
    } catch { /* storage may be blocked */ }
  },
  owns: (n: WebNode) => cheating || owned.has(n),
  /** Unlocked nodes and the ones right after them; the rest stays hidden. */
  visible: (n: WebNode) => cheating || n === WEB || owned.has(parents.get(n)!),
  level: (track: TrackId) => (cheating ? nodes : [...owned]).filter((n) => n.track === track).length,
  /** Banked at once, so leaving in the middle of a run loses nothing. */
  earn(gb: number) {
    if (cheating) return;
    ram += gb;
    save();
  },
  /** Takes over what was reached on all devices together: the RAM ever earned, and the unlocked nodes. Two devices may have spent the same RAM; that is let go. */
  adopt(lifetime: number, ids: string[]) {
    owned.clear();
    own(ids);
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
};
export const gb = (n: number) => (n < 1024 ? `${n} GB` : `${(n / 1024).toFixed(1)} TB`);
