import { TREE, type UpgradeId } from './balance';

/** What carries over between runs. Points are RAM, counted in GB. */
const KEY = 'wafer-games.progress';
export const nodes = TREE.flatMap((b) => b.nodes);
const levels = {} as Record<UpgradeId, number>;
let ram = 0;

function load() {
  let saved: { ram?: unknown; levels?: Record<string, unknown> } = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* blocked or damaged storage: start afresh */ }
  const whole = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0);
  ram = whole(saved.ram);
  for (const n of nodes) levels[n.id] = Math.min(n.levels.length, whole(saved.levels?.[n.id]));
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ ram, levels })); } catch { /* storage may be blocked */ }
}
load();

export const progress = {
  get ram() { return ram; },
  level: (id: UpgradeId) => levels[id],
  /** Banked at once, so leaving in the middle of a run loses nothing. */
  earn(gb: number) { ram += gb; save(); },
  /** Name of the upgrade that has to come first, or null. */
  blockedBy(id: UpgradeId) {
    const branch = TREE.find((b) => b.nodes.some((n) => n.id === id))!.nodes;
    const before = branch[branch.findIndex((n) => n.id === id) - 1];
    return before && !levels[before.id] ? before.name : null;
  },
  /** Price of the next level, or undefined when it is maxed out. */
  price: (id: UpgradeId) => nodes.find((n) => n.id === id)!.levels[levels[id]]?.price,
  canBuy(id: UpgradeId) {
    const price = this.price(id);
    return price !== undefined && price <= ram && !this.blockedBy(id);
  },
  buy(id: UpgradeId) {
    if (!this.canBuy(id)) return false;
    ram -= this.price(id)!;
    levels[id]++;
    save();
    return true;
  },
};
export const gb = (n: number) => (n < 1024 ? `${n} GB` : `${(n / 1024).toFixed(1)} TB`);
