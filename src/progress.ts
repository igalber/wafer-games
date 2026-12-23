import { lab } from './lab';
import { TRACKS, type TrackId, WEB, type WebNode } from './balance';

/** What carries over between runs. Points are RAM, counted in GB. */
const KEY = 'wafer-games.progress';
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

function load() {
  let saved: { ram?: unknown; owned?: unknown; levels?: Record<string, unknown> } = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* blocked or damaged storage: start afresh */ }
  const whole = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0);
  ram = whole(saved.ram);
  // Parents come first in nodes, so nothing is owned without what leads to it.
  if (Array.isArray(saved.owned)) {
    for (const n of nodes) if (saved.owned.includes(n.id) && (n === WEB || owned.has(parents.get(n)!))) owned.add(n);
  } else if (saved.levels) {
    // Saved by the earlier tree, which had levels: give the RAM back to spend again.
    for (const track of Object.keys(TRACKS)) {
      for (const n of nodes.filter((o) => o.track === track).slice(0, whole(saved.levels[track]))) ram += n.price;
    }
    save();
  }
}
function save() {
  if (lab.on) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ram, owned: [...owned].map((n) => n.id) })); } catch { /* storage may be blocked */ }
}
if (lab.on) { if (lab.full) for (const n of nodes) owned.add(n); } else load();

export const progress = {
  get ram() { return ram; },
  get count() { return owned.size; },
  /** All RAM ever earned: what is left, and what the unlocked nodes cost. */
  get lifetime() { return [...owned].reduce((sum, n) => sum + n.price, ram); },
  owns: (n: WebNode) => owned.has(n),
  /** Unlocked nodes and the ones right after them; the rest stays hidden. */
  visible: (n: WebNode) => n === WEB || owned.has(parents.get(n)!),
  level: (track: TrackId) => [...owned].filter((n) => n.track === track).length,
  /** Banked at once, so leaving in the middle of a run loses nothing. */
  earn(gb: number) { ram += gb; save(); },
  canBuy(n: WebNode) { return !owned.has(n) && this.visible(n) && n.price <= ram; },
  buy(n: WebNode) {
    if (!this.canBuy(n)) return false;
    ram -= n.price;
    owned.add(n);
    save();
    return true;
  },
};
export const gb = (n: number) => (n < 1024 ? `${n} GB` : `${(n / 1024).toFixed(1)} TB`);
