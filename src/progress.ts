import { KEPT, NODES, NODES_FROM, priceOf, ROBOT, SHRINK_FROM, STOCK, STOCK_IDS, type StockId, type TrackId, WEB, type WebNode } from './balance';
import { type Effect, isEffect } from './cheats';
import { levelsOf, most, nextEra, nodeOf, type Save, stockId, upgradeId } from './save';
import { bringOver, drop, keep, look, read, SAVED } from './storage';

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
/** What is saved. Another tab of the game may add to it at any time, so `load` comes before each use. `stock`: FOUPs and supplies bought on top of the free first ones. All of this is of the technology node that the player is on, `node`, a place in NODES; so is `wave`, the last one that the player got to there.
    `peak`: from the first time on that the player has left a node, the best levels of the upgrades in ROBOT until then; empty before. `era`: when that was last, as the save has it; 0 before, and after starting over. */
interface Bank { node: number; ram: number; owned: Set<WebNode>; stock: Stock; wave: number; peak: number[]; era: number }
let bank: Bank = { node: 0, ram: 0, owned: new Set(), stock: {}, wave: 0, peak: [], era: 0 };
/** All fields as they were read, and the upgrades among them that this version does not know. A later one may have saved them in another tab, so they stay. */
let rest: Record<string, any> = {}, unknown: string[] = [];
/** What counts on this page. It follows what is saved only between runs; see `renew`. */
let { node, owned, stock, peak, era } = bank;
/** The cheats that are on. With any of them nothing that is reached is kept: no RAM, achievements or records. What was saved stays as it is. */
let cheats: Effect[] = [];

/** Whoever has a node keeps it, even when what leads to it is missing: the web has been rearranged since it was bought. */
const own = (ids: unknown[], node: number) => new Set(nodes.filter((n) => ids.includes(upgradeId(n.id, node))));
const whole = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0);
function store(from: unknown, node: number): Stock {
  const all = Object(from) as Record<string, unknown>;
  return Object.fromEntries(STOCK_IDS.flatMap((id) => {
    const n = Math.min(whole(all[stockId(id, node)]), STOCK[id].most.at(-1)! - 1);
    return n ? [[id, n]] : [];
  }));
}
/** A later version may know more nodes than this one, whose rules then are those of the last it knows. */
const known = (node: number) => Math.min(node, NODES.length - 1);
const price = (gb: number, on = bank.node) => priceOf(gb, known(on));
/** Whether an upgrade was there from the start. */
const given = (n: WebNode) => bank.node > 0 && n.id === KEPT;
/** What the unlocked nodes and the storeroom have cost. */
const spent = () => [...bank.owned].reduce((sum, n) => sum + (given(n) ? 0 : price(n.price)), STOCK_IDS.reduce((sum, id) => sum + (bank.stock[id] ?? 0) * price(STOCK[id].price), 0));
const strings = (ids: unknown[]) => ids.filter((id): id is string => typeof id === 'string');
bringOver();
const load = () => look(KEY, (saved) => {
  const ids: unknown[] = Array.isArray(saved.owned) ? saved.owned : [];
  const node = nodeOf(strings(ids));
  rest = saved;
  unknown = strings(ids).filter((id) => !nodes.some((n) => upgradeId(n.id, node) === id));
  bank = { node, ram: whole(saved.ram), owned: own(ids, node), stock: store(saved.stock, node), wave: whole(saved.wave), peak: Array.isArray(saved.peak) ? saved.peak.map(whole) : [], era: whole(saved.era) };
});
/** How much of a counter has come from the other devices of the sync link in which this one has that id. It is saved in the same item as the counter: two items never reach another tab at the same time,
    and one that knew only half of it would count too much or too little as its own. */
export type Others = [device: string, amount: number];
/** What this device has added to a counter itself. `otherwise`: what the others have, if that is not saved with it. */
export const share = (all: number, others: unknown, device: string, otherwise: number) => all - (Array.isArray(others) && others[0] === device ? whole(others[1]) : otherwise);
/** As they are saved, here and in the sync. */
const ownedIds = () => [...bank.owned].map((n) => upgradeId(n.id, bank.node));
const stockIds = () => Object.fromEntries(Object.entries(bank.stock).map(([id, n]) => [stockId(id, bank.node), n]));
const save = () => keep(KEY, {
  ...rest, ram: bank.ram, owned: [...unknown, ...ownedIds()], stock: { ...Object(rest.stock), ...stockIds() },
  wave: bank.wave || undefined, peak: bank.peak.length ? bank.peak : undefined, era: bank.era || undefined, // Not there until there is something to say.
});
/** Whether what is saved is still that of the run on this page: the player may have left the node in another tab, or on another device. */
const current = () => bank.node === node && bank.era === era;
/** From now on what is saved counts on this page. */
function use() {
  load();
  ({ node, owned, stock, peak, era } = bank);
}
use();
try { cheats = (localStorage.getItem(CHEAT) ?? '').split(',').filter(isEffect); } catch { /* storage may be blocked */ }

/** Erases everything the player has reached: what is marked with `reset` in storage.ts. The page must be reloaded after it. */
export function wipe() {
  for (const { name, reset } of Object.values(SAVED)) {
    if (reset) drop(name);
  }
}

/** Puts an empty node in the place of this one. What the robot had there is remembered. */
function leave(next: number, at: number) {
  const levels = most(bank.peak, levelsOf(ownedIds()));
  unknown = [];
  // The others have added nothing there yet.
  rest = { ...rest, stock: {}, others: Array.isArray(rest.others) ? [rest.others[0], 0] : undefined };
  bank = { node: next, ram: 0, owned: next ? own([upgradeId(KEPT, next)], next) : new Set(), stock: {}, wave: 0, peak: levels, era: at };
  save();
  use();
}
/** As `leave`, but because the player wants it, so it also counts for the synced devices. There is no way back, so the backup goes too. */
function moveTo(next: number) {
  let linked = 0;
  try { linked = whole(JSON.parse(read(SAVED.sync.name) ?? '{}').era); } catch { /* damaged */ }
  leave(next, nextEra(Math.max(bank.era, linked)));
  drop(SAVED.backup.name);
}

const all = () => cheats.includes('upgrades');
/** Whether this node or any after it is unlocked. */
const leads = (n: WebNode): boolean => owned.has(n) || n.next.some(leads);

export const progress = {
  /** What is saved, whether cheating or not, as are `bought`, `has`, `lifetime` and `stocked`. All others are about what counts on this page. */
  get ram() { load(); return bank.ram; },
  /** Always the plain ids, as they are in WEB, whatever the node: the statistics know no others. */
  get bought() { load(); return [...bank.owned].map((n) => n.id); },
  has(track: TrackId) { load(); return [...bank.owned].some((n) => n.track === track); },
  /** All RAM ever earned on this technology node: what is left, and what the unlocked upgrades and the storeroom cost there. */
  get lifetime() { load(); return bank.ram + spent(); },
  /** How much of it this device has earned itself, as `share` says. */
  share(device: string, others: number) { load(); return share(progress.lifetime, rest.others, device, others); },
  /** Lets the upgrades count that were bought in another tab, or on another device. Only between runs. */
  renew: use,
  /** The technology node that is played on, a place in NODES. */
  get node() { return known(node); },
  /** The last wave that the player got to on this node, in any finished run, or in one that got past NODES_FROM. */
  get wave() { load(); return bank.wave; },
  /** Whether the player has ever left a node, for the next one or the first, and not started over since. */
  get again() { load(); return bank.peak.length > 0; },
  /** When the player last left a node, as an era of the save; 0 if never, or if this device has it only from its link. */
  get era() { load(); return bank.era; },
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
  visible: (n: WebNode) => all() || n === WEB || leads(n)
    // On a later node KEPT is owned without the first one, which still has to come first: or the levels of a track would not come in their order.
    || (owned.has(parents.get(n)!) && (!node || owned.has(WEB))),
  level: (track: TrackId) => (all() ? nodes : [...owned]).filter((n) => n.track === track).length,
  /** The best level ever, on whatever node, of an upgrade of the robot or its ports: what counts in Olympics and Practice. */
  best: (track: TrackId) => Math.max(progress.level(track), peak[(ROBOT as readonly TrackId[]).indexOf(track)] ?? 0),
  /** Banked at once, so leaving in the middle of a run loses nothing. Not in a run on a node that the player has left meanwhile. */
  earn(gb: number) {
    if (cheats.length) return;
    load();
    if (!current()) return;
    bank.ram += gb;
    save();
  },
  /** A run on this page has got to this wave. */
  reach(wave: number) {
    if (cheats.length) return;
    load();
    if (!current() || wave <= bank.wave) return;
    bank.wave = wave;
    save();
  },
  /** The same from the list of finished runs, as they do not say on which node they were: so only until the player has left one. */
  reachBefore(wave: number) {
    load();
    if (progress.again || bank.node || wave <= bank.wave) return;
    bank.wave = wave;
    save();
  },
  /** Whether the player may move to the next node. */
  get shrinkable() { load(); return !cheats.length && bank.wave > SHRINK_FROM && bank.node + 1 < NODES.length; },
  /** Moves to the next node, for good: without RAM, upgrades and storeroom, but with KEPT. Saved at once; returns whether it was allowed. Only between runs. */
  shrink() {
    use();
    if (!progress.shrinkable) return false;
    moveTo(bank.node + 1);
    return true;
  },
  /** Begins again on the first node, for good. Records, achievements and `best` stay. Only between runs. */
  restart() {
    use();
    if (!cheats.length && nodesKnown()) moveTo(0);
  },
  /** To be called before a sync link takes over whose save is of this node and era. Whoever is on the later node stays there, and brings the others along; the progress of an earlier one is put away, or its RAM would count on the later one. */
  join(there: number, from: number) {
    load();
    if (bank.node < there) leave(0, 0);
    else if (bank.node > there) bank.era = nextEra(Math.max(from, bank.era));
    else bank.era = Math.min(bank.era, from);
    rest = { ...rest, others: undefined };
    save();
    use();
  },
  /** What of this goes into a save, but for the RAM. */
  get rows(): Pick<Save, 'owned' | 'stock' | 'path'> {
    load();
    const { wave, peak } = bank;
    return { owned: ownedIds(), stock: stockIds(), ...((peak.length || wave > NODES_FROM) && { path: [wave, ...peak] }) };
  },
  /** Takes over what was reached on all devices together: the RAM ever earned, the unlocked nodes and the storeroom, and how far the player has got. Two devices may have spent the same RAM; that is let go. */
  adopt(lifetime: number, { owned: ids, stock: bought, path: [wave = 0, ...peak] = [] }: Pick<Save, 'owned' | 'stock' | 'path'>, era: number, others?: Others) {
    load();
    const node = nodeOf(ids);
    // Not what only a later version knows: it is not in the price, and comes back with the sync.
    unknown = [];
    rest = { ...rest, stock: {}, others };
    bank = { node, ram: 0, owned: own(ids, node), stock: store(bought, node), wave, peak, era };
    bank.ram = Math.max(0, lifetime - spent());
    save();
    use();
  },
  canBuy(n: WebNode) { return !this.owns(n) && this.visible(n) && price(n.price, node) <= this.ram; },
  buy(n: WebNode) {
    use(); // Another tab may have spent the RAM.
    if (!this.canBuy(n)) return false;
    bank.ram -= price(n.price);
    bank.owned.add(n);
    save();
    return true;
  },
  /** What something costs on this node; `gb` is what it costs on the first one. */
  price: (gb: number) => price(gb, node),
  /** How many of these can be owned by now. */
  quota: (id: StockId) => STOCK[id].most[progress.level(STOCK[id].quota)],
  /** How many there are at the start of a run: the free one and what was bought. With all upgrades the storeroom is full. */
  stock: (id: StockId) => (!progress.level(id) ? 0 : all() ? progress.quota(id) : 1 + (stock[id] ?? 0)),
  /** What was bought. */
  get stocked() { load(); return { ...bank.stock }; },
  /** How many of a pack of `n` the quota and the RAM allow. */
  fits: (id: StockId, n: number) => (all() || !progress.level(id) ? 0 : Math.max(0, Math.min(n, progress.quota(id) - progress.stock(id), Math.floor(progress.ram / price(STOCK[id].price, node))))),
  /** Buys a pack, or as much of it as fits; returns how many. */
  restock(id: StockId, n: number) {
    use();
    const count = progress.fits(id, n);
    if (!count) return 0;
    bank.ram -= count * price(STOCK[id].price);
    bank.stock[id] = (bank.stock[id] ?? 0) + count;
    save();
    return count;
  },
};
/** Whether the player may see anything about nodes. Once so, it stays until the player starts over. */
export const nodesKnown = () => progress.wave > NODES_FROM || progress.node > 0 || progress.again;
export const gb = (n: number) => (n < 1024 ? `${n} GB` : `${(n / 1024).toFixed(1)} TB`);
