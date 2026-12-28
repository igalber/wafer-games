import { expect, test } from '@playwright/test';
import { BADGES } from '../../src/badges';
import { KEPT, ROBOT, STOCK_IDS, WEB } from '../../src/balance';
import { clean, keysOf, levelsOf, merge, most, newKey, nextEra, nodeOf, renew, REST, type NightRow, type RunRow, same, type Save, seal, type Share, stockId, total, upgradeId, upgradesOf, withoutRam } from '../../src/save';
import { CAMERAS, settingsNow } from '../../src/settings';
import { NAME_LENGTH } from '../../src/names';
import * as released from './released';

/* The laws that keep synced devices level, tried on many saves made with a seeded generator, and on devices of three versions that sync with each other. */

/** The same numbers in every run. */
function dice(seed: number) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const upTo = (n: number) => Math.floor(next() * (n + 1));
  return {
    next, upTo,
    one: <T>(all: readonly T[]) => all[upTo(all.length - 1)],
    some: <T>(all: readonly T[], share = next()) => all.filter(() => next() < share),
    list: <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i)),
  };
}
type Dice = ReturnType<typeof dice>;

const nodes = (n: typeof WEB): string[] => [n.id, ...n.next.flatMap(nodes)];
const OWNED = nodes(WEB), DONE = BADGES.map((b) => b.id), T = 1.8e12;
/** The achievements from before the latest ones, which take the room of a few runs. */
const EARLIER = DONE.filter((id) => !/^(k[wtrfpsx]|bl|sv|td|dd|er|su|rh|breakthrough|n14|pq|dfm|respin)$/.test(id));
const device = (i: number) => `dabc${String(i).padStart(3, '0')}`;
/** Always the same run for a time, as there is only one. */
const run = (i: number): RunRow => { const d = dice(i); return [T + i * 86_400_123, d.upTo(d.one([90, 9_000, 9_999_999])), 1 + d.upTo(99), d.upTo(12_345), d.upTo(999_999), d.upTo(90)]; };
const night = (i: number): NightRow => { const d = dice(i + 7); return [T + i, 1 + d.upTo(d.one([5, 3599])), 1 + d.upTo(9999)]; };
const NAMES = ['', 'Dana', 'Mr. Wafer-Man 42', 'W'.repeat(64)];

/** For each era since when the records count: in some of them the player has started over, in the others left a node. The same for all saves of one player. */
type History = Record<number, number>;
const RESETS: History = { 1001: 1001, 1002: 1002 }, HISTORIES: History[] = [RESETS, { 1001: 1000, 1002: 1000 }, { 1001: 1001, 1002: 1001 }];
/** A save as the game writes it, of up to so many devices. */
function played(d: Dice, devices = d.one([1, 3, 10, 30, 50]), history = RESETS): Save {
  const era = d.one([1000, 1000, 1000, 1001, 1002]), much = d.one([0.1, 0.5, 1]), at = () => T + d.upTo(3);
  const count = () => d.upTo(d.one([0, 9, 999, 999_999])), node = era === 1001 && history !== RESETS ? 1 : 0;
  return clean({
    era, since: era === 1000 ? d.one([0, 7, 1000]) : history[era],
    devices: Object.fromEntries(d.some(d.list(devices, (i) => i), much).map((i) => [device(i), [count(), count()]])),
    owned: d.some(OWNED, much).map((id) => upgradeId(id, node)), done: d.some(DONE, much), stock: Object.fromEntries(d.some(STOCK_IDS, much).map((id) => [stockId(id, node), 1 + d.upTo(28)])),
    score: count(), metres: d.next() * 89, streak: count(),
    runs: d.some(d.list(60, run), much), throws: d.some(d.list(14, (i) => [T + i, dice(i).next() * d.one([1, 89])]), much), streaks: d.some(d.list(14, (i) => [T + i, d.upTo(9999)]), much),
    nights: d.next() < 0.5 ? d.some(d.list(14, night), much) : [],
    ...(history !== RESETS && { path: era === 1000 ? [d.one([0, 25])] : [d.upTo(50), ...ROBOT.map(() => d.upTo(5))] }),
    settings: Object.fromEntries(d.some([
      ['volume', [d.upTo(100) / 100, at()]], ['hideTips', [d.one([true, false]), at()]], ['camera', [d.one(['auto', 'overview']), at()]], ['name', [d.one(NAMES), at()]],
      ['country', [d.one(['', 'IL']), at()]], ['board', [d.one(['', 'x'.repeat(22)]), at()]], ['freshTold', [d.one([true, false]), at()]],
    ], much)),
  });
}
/** Any JSON at all, sometimes with names that are special in JavaScript. */
function anything(d: Dice, levels = d.upTo(6)): unknown {
  const kind = levels ? d.upTo(8) : d.upTo(5);
  if (kind < 6) return [null, true, d.next() * 1e15, -d.upTo(9), 'x'.repeat(d.upTo(d.one([3, 200]))), d.one(['א"\\\n', '😀', '\ud800'])][kind];
  if (kind < 7) return d.list(d.upTo(5), () => anything(d, levels - 1));
  return Object.fromEntries(d.list(d.upTo(5), () => [d.one(['a', 'b', '2026-12', 'a b', '__proto__', 'constructor']), anything(d, levels - 1)]));
}
const FIELDS = ['season', 'daily', 'Z', 'a', 'medals', 'x'.repeat(24), 'x'.repeat(25), '7', 'a b', '__proto__', 'constructor', 'toString', '<b>'];
/** With fields that this version does not know, which may be too many, too large or not allowed. */
const extended = (d: Dice, s: Save) => clean({ ...s, ...Object.fromEntries(d.some([...FIELDS, ...d.list(20, (i) => `f${i}`)]).map((name) => [name, d.one([d.upTo(9), 'y'.repeat(d.upTo(140)), anything(d)])])) });
/** What no version of the game would write. */
function forged(d: Dice) {
  const text = () => d.one(['W', 'ש', '😀', '\n', '\ud800']).repeat(d.upTo(32)), n = () => d.one([0, 7, -1, 1.5, d.next(), 1e14, 1e300, NaN]);
  const rows = (length: number) => d.list(d.upTo(40), () => d.list(d.upTo(1) + length, n));
  return extended(d, renew(clean({
    ...played(d), devices: Object.fromEntries(d.list(d.upTo(60), (i) => [device(i), [n(), n(), n()]])), owned: d.list(d.upTo(60), (i) => 'n'.repeat(d.upTo(24)) + i), done: anything(d),
    metres: n(), runs: rows(6), throws: rows(2), streaks: rows(2), settings: Object.fromEntries(d.list(d.upTo(20), (i) => ['k'.repeat(i + 1), [d.one([text(), n(), true, 'true']), d.one([1, 2, 1e14])]])),
  })));
}

const NEVER_LEFT_OUT = ['era', 'since', 'devices', 'owned', 'done', 'stock', 'score', 'metres', 'streak', 'throws', 'streaks', 'nights', 'settings'] as const;
const only = (s: Save, fields: readonly string[]) => Object.fromEntries(Object.entries(s).filter(([k]) => fields.includes(k)));
const unknown = (s: Save) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'runs' && !(NEVER_LEFT_OUT as readonly string[]).includes(k)));
const text = (s: Save) => JSON.stringify(s);
/** What the server takes: 5,000 characters, less the encryption. */
const ROOM = 3_722;
const size = (s: Save) => new TextEncoder().encode(text(s)).length;
const least = (s: Save) => size({ ...only(s, NEVER_LEFT_OUT), runs: [] } as unknown as Save);

// Put together in threes, a forged one may cost some of the runs or unknown fields; the last test of the devices shows that they become level all the same.
test('saves that the game writes are put together the same in any order, with fields of later versions too', () => {
  const d = dice(1);
  let short = 0, dropped = 0;
  for (let i = 0; i < 500; i++) {
    const [a, b, c] = d.list(3, () => (d.next() < 0.5 ? played(d) : extended(d, played(d)))), all = merge(merge(a, b), c);
    expect(text(merge(a, merge(b, c))), `${i}`).toBe(text(all));
    expect(text(merge(c, merge(b, a))), `${i}`).toBe(text(all));
    for (const s of [a, b, c, merge(a, b), all]) expect(text(merge(all, s)), `${i}`).toBe(text(all));
    if (all.runs.length < 15 && merge(clean({ ...a, devices: {} }), clean({ ...b, devices: {} })).runs.length > 15) short++;
    if (Object.keys(unknown(all)).length < Object.keys({ ...unknown(a), ...unknown(b), ...unknown(c) }).length) dropped++;
  }
  expect(Math.min(short, dropped), `${short}, ${dropped}`).toBeGreaterThan(20); // Or it tries too little.
});

test('also when the player has left nodes in between, but for the runs that find no room', () => {
  const d = dice(8);
  let left = 0;
  for (let i = 0; i < 500; i++) {
    const history = d.one(HISTORIES), [a, b, c] = d.list(3, () => played(d, d.one([1, 3, 10, 30]), history)), all = merge(merge(a, b), c);
    const eras = new Set([a, b, c].map((s) => s.era)).size;
    // A save of an earlier era has taken room with what is not in the later one.
    const told = (s: Save) => text(eras > 1 ? { ...s, runs: [] } : s);
    if (eras > 1 && history !== RESETS) left++;
    expect(text(merge(b, a)), `${i}`).toBe(text(merge(a, b)));
    expect(told(merge(a, merge(b, c))), `${i}`).toBe(told(all));
    expect(told(merge(c, merge(b, a))), `${i}`).toBe(told(all));
    for (const s of [a, b, c, merge(a, b), all]) expect(told(merge(all, s)), `${i}`).toBe(told(all));
    expect(size(all)).toBeLessThanOrEqual(ROOM);
  }
  expect(left).toBeGreaterThan(100);
});

test('forged saves too are cleaned once and for all, and put together the same whichever comes first', () => {
  const d = dice(2);
  for (let i = 0; i < 500; i++) {
    const a = forged(d), b = d.next() < 0.5 ? forged(d) : extended(d, played(d)), both = merge(a, b);
    expect(text(clean(a)), `${i}`).toBe(text(a));
    expect(text(clean(JSON.parse(text(a)))), `${i}`).toBe(text(a));
    expect(text(merge(b, a)), `${i}`).toBe(text(both));
    for (const s of [a, b, both]) expect(text(merge(both, s)), `${i}`).toBe(text(both));
    for (const s of [a, b, both]) if (least(s) <= ROOM) expect(size(s), `${i}`).toBeLessThanOrEqual(ROOM);
  }
});

test('only the oldest runs that are not among the best are left out for want of room, and never for an unknown field', () => {
  const d = dice(3);
  for (let i = 0; i < 300; i++) {
    const s = { ...played(d, 60), runs: d.some(d.list(60, run)), nights: [] } as Save, before = released.clean(s), now = clean({ ...s, season: 'y'.repeat(100), daily: [1, 2] });
    expect(only(now, NEVER_LEFT_OUT)).toEqual(only(before, NEVER_LEFT_OUT));
    expect(text(clean(s))).toBe(text(clean({ ...only(now, NEVER_LEFT_OUT), runs: now.runs })));
    const kept = new Set(now.runs.map(String)), out = before.runs.filter((r) => !kept.has(String(r))), best = [...before.runs].sort((a, b) => b[1] - a[1]).slice(0, 10).map(String);
    expect(now.runs.every((r) => before.runs.some((o) => String(o) === String(r)))).toBe(true);
    if (now.runs.length < 10) expect(best.map(String).slice(0, kept.size).every((r) => kept.has(r))).toBe(true);
    else for (const r of out) expect(best.includes(String(r)) || now.runs.some((o) => o[0] < r[0] && !best.includes(String(o)))).toBe(false);
  }
});

test('saves of up to nine devices, without a night, are read and put together as the released version does', () => {
  const d = dice(4), real = (s: Save) => ({ ...s, devices: Object.fromEntries(Object.entries(s.devices).filter(([, n]) => n[0] || n[1])) });
  for (let i = 0; i < 500; i++) {
    const [a, b] = d.list(2, () => ({ ...played(d, 9), nights: [], done: d.some(EARLIER), ...d.one([{ era: 0 }, { era: 1 }, { era: 999 }, { era: 1000 }, { era: 1000, since: 0 }, { era: 1000, since: 1 }, { era: 999, since: 1 }, { era: 1001, since: 1001 }]), devices: Object.fromEntries(d.some(d.list(9, (j) => [device(j), [d.upTo(3) * 123_456, d.upTo(3) * 12_345]]))) }) as Save);
    expect(text(clean(a)), `${i}`).toBe(text(real(released.clean(a))));
    expect(text(merge(clean(a), clean(b))), `${i}`).toBe(text(real(released.merge(released.clean(a), released.clean(b)))));
  }
});

test('an unknown field is kept as it is, unless it is too large, too deep or badly named', () => {
  const season = { best: [[3, 1.5], null], 'week-51': { done: true, title: 'א"\\' } };
  const kept = (part: object) => unknown(clean(part));
  expect(kept({ zone: 0, season })).toEqual({ season, zone: 0 });
  expect(Object.keys(kept({ zone: 0, season }))).toEqual(['season', 'zone']);
  expect(renew(clean({ era: 3, season }))).toMatchObject({ era: 1000, season });
  expect(unknown(merge(clean({ season }), clean({ era: 1 })))).toEqual({}); // The player has started over.
  expect(unknown(merge(clean({ season: 9 }), clean({ season: 10 })))).toEqual({ season: 10 });
  expect(unknown(merge(clean({ season: 'b' }), clean({ season: 'a' })))).toEqual({ season: 'b' });
  expect(kept({ a: 'y'.repeat(152), b: 'y'.repeat(153), c: 'ש'.repeat(77) })).toEqual({ a: 'y'.repeat(152) }); // 160 bytes, with its name.
  expect(kept({ a: [[[[1]]]], b: [[[[[1]]]]], c: Infinity, d: undefined })).toEqual({ a: [[[[1]]]] });
  for (const odd of ['{"__proto__":{"era":7}}', '{"a":{"__proto__":{"x":1}}}', '{"a":[{"constructor":1}]}', '{"toString":1}', '{"a b":1}', '{"7":1}', `{"${'a'.repeat(25)}":1}`]) {
    expect(text(clean(JSON.parse(odd))), odd).toBe(text(clean({})));
  }
  expect(({} as any).x).toBeUndefined();
  const many = Object.fromEntries(Array.from({ length: 999 }, (_, i) => [`f${i}`, 'y'.repeat(100)]));
  expect(Object.keys(kept(many)).length).toBeLessThan(20);
  expect(Object.keys(kept({ ...many, runs: Array.from({ length: 25 }, (_, i) => run(i)), owned: OWNED, done: DONE })).length).toBeLessThan(5);
});

/* ---------- Devices ---------- */

interface Version { clean(v: unknown): Save; merge(a: Save, b: Save): Save }
const current: Version = { clean, merge };
type Later = Save & { season: number; skins: string[] };
/** A version to come, with two more fields. */
const later: Version = {
  clean(v) {
    const { season, skins, ...rest } = Object(v);
    return { ...clean(rest), season: Number(season) || 0, skins: [...new Set<string>(skins ?? [])].sort() } as Save;
  },
  merge(a, b) {
    const [x, y] = [a, b] as Later[], both = merge(a, b);
    return later.clean(a.era === b.era ? { ...both, season: Math.max(x.season, y.season), skins: [...x.skins, ...y.skins] } : both);
  },
};
/** The function, without the encryption. */
class Server {
  text = ''; version = 0; stored = 0;
  put(version: number, next: string) {
    if (version !== this.version || new TextEncoder().encode(next).length > ROOM) return false;
    this.text = next;
    this.version++;
    this.stored++;
    return true;
  }
}
/** What sync.ts does with a save, and what it leaves on the device. */
class Device {
  ram = 0; bonks = 0; all: any; others: Save['devices'] = {}; known: Save | null = null;
  constructor(readonly version: Version, public id: string, start: Partial<Later> = {}) { this.all = { era: 1000, since: 1000, runs: [], season: 0, skins: [], ...start }; }
  collect() {
    const [ram, bonks] = total(this.others), { season, skins, ...rest } = this.all;
    return this.version.clean({ ...rest, ...(this.version === later && { season, skins }), devices: { ...this.others, [this.id]: [this.ram - ram, this.bonks - bonks] } });
  }
  takeOver() {
    const all = this.version.merge(this.collect(), this.known!);
    [this.ram, this.bonks] = total(all.devices);
    const goesOn = all.era === this.all.era || (this.version !== released && all.since <= this.all.since);
    const own = goesOn ? this.all.runs.filter((r: RunRow) => !all.runs.some((o) => o[0] === r[0])) : [];
    this.all = { ...this.all, path: undefined, ...all, runs: [...own, ...all.runs] };
    const { [this.id]: _, ...others } = all.devices;
    this.others = others;
  }
  load(server: Server) { this.known = renew(this.version.clean(JSON.parse(server.text))); }
  /** With a new id, as a device that opens the link. */
  join(server: Server, id: string) {
    this.load(server);
    this.id = id;
    this.others = this.known!.devices;
    this.takeOver();
  }
  /** Returns whether it had anything to send. */
  sync(server: Server) {
    this.load(server);
    this.takeOver();
    const next = this.version.merge(this.collect(), this.known!);
    if (same(next, this.known!)) return false;
    expect(server.put(server.version, text(next)), 'refused').toBe(true);
    this.known = next;
    return true;
  }
  /** What `leave` in progress.ts does; the player moves to this node. */
  leave(node: number, era: number) {
    this.ram = 0;
    this.others = withoutRam(this.others);
    const { owned = [], path = [] } = this.all;
    this.all = { ...this.all, era, owned: node ? [upgradeId(KEPT, node)] : [], stock: {}, path: [0, ...most(path.slice(1), levelsOf(owned))] };
  }
  /** What `startOver` in sync.ts does, after `wipe`. */
  reset(era: number) {
    this.ram = this.bonks = 0;
    this.others = {};
    this.all = { era, since: era, runs: [] };
  }
  /** Something is reached here. */
  play(d: Dice, at: number) {
    this.ram += d.upTo(90);
    this.bonks += d.upTo(9);
    const { all } = this;
    all.runs = [...all.runs, run(at)];
    all.owned = [...new Set([...all.owned ?? [], this.version === released ? d.one(OWNED) : upgradeId(d.one(OWNED), nodeOf(all.owned ?? []))])];
    all.done = [...new Set([...all.done ?? [], d.one(DONE)])];
    all.throws = [...all.throws ?? [], [T + at, d.next() * 89]].sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (this.version !== released) all.nights = [...all.nights ?? [], night(at)];
    all.settings = { ...all.settings, [d.one(['volume', 'name'])]: [d.one(NAMES), T + at] };
    if (this.version === later) all.season++, all.skins = [...all.skins, `s${d.upTo(5)}`];
  }
}
/** Lets the devices sync in turns until none of them sends any more; fails if that takes long. */
function settle(d: Dice, server: Server, devices: Device[]) {
  for (let round = 0; round < 6; round++) if (!devices.map((_, i) => devices[(i + round) % devices.length]).sort(() => d.next() - 0.5).map((x) => x.sync(server)).some(Boolean)) return;
  throw new Error('they go on sending');
}

test('devices of the released, this and a later version become level, and then stop sending', () => {
  const d = dice(5);
  for (let i = 0; i < 50; i++) {
    const server = new Server(), devices = [released, current, later].map((v, j) => new Device(v, device(j)));
    let ram = 0, at = 0, season = 0;
    server.put(0, text(devices[2].collect()));
    for (let step = 0; step < 40; step++) {
      const x = step < 3 ? devices[step] : d.one(devices), before = x.ram;
      x.play(d, at++);
      if (x.ram === before) x.ram++; // With nothing at all, the released version lists itself again after each save of the others.
      ram += x.ram - before;
      if (d.next() < 0.6) x.sync(server);
    }
    settle(d, server, devices);
    season = devices[2].all.season;
    const [a, b, c] = devices.map((x) => { x.load(server); return x; }), saved = JSON.parse(server.text);
    for (const x of devices) expect(x.ram).toBe(ram);
    expect(saved).toMatchObject({ season, skins: devices[2].all.skins });
    expect(season).toBeGreaterThan(0);
    for (const x of [b, c]) expect(only(x.known!, [...NEVER_LEFT_OUT, 'runs'])).toEqual({ ...a.known, nights: x.known!.nights });
    // The released version leaves them out of what it sends, and the others put them back.
    expect(saved.nights).toHaveLength(10);
    expect(b.known!.nights).toEqual(c.known!.nights);
    expect(devices.some((x) => x.sync(server))).toBe(false);
  }
});

/* ---------- Leaving a node ---------- */

/** Two devices on a link, on which much was reached on the first node. */
function pair(second: Version = current) {
  const server = new Server(), pc = new Device(current, device(0)), phone = new Device(second, device(1));
  pc.ram = 500;
  pc.bonks = 50;
  Object.assign(pc.all, { owned: ['servo1', 'port1', 'port2', 'align1', 'laser1'], done: ['first'], stock: { laser: 3 }, score: 900, metres: 40, runs: [run(1)], path: [31] });
  server.put(0, text(pc.collect()));
  phone.join(server, device(1));
  phone.ram += 30;
  phone.bonks += 3;
  phone.sync(server);
  pc.sync(server);
  expect([pc.ram, phone.ram]).toEqual([530, 530]);
  return { server, pc, phone };
}
const [PORT, ALIGN] = ['port', 'align'].map((track) => (ROBOT as readonly string[]).indexOf(track) + 1);
const level = (server: Server, ...devices: Device[]) => settle(dice(1), server, devices);

for (const [what, node] of [['the next node', 1], ['the first node again', 0]] as const) {
  test(`a device that was offline while the player moved to ${what} brings its records, and neither RAM nor upgrades`, () => {
    for (const first of [0, 1]) {
      const { server, pc, phone } = pair();
      if (!node) { pc.leave(1, 2000); level(server, pc, phone); phone.ram += 9; phone.all.owned.push('n1-hoist1'); phone.all.stock = { nalaser: 2 }; }
      else { phone.ram += 9; phone.all.owned.push('hoist1'); phone.all.stock = { laser: 5 }; }
      Object.assign(phone.all, { score: 5000, metres: 60, runs: [...phone.all.runs, run(2)], done: ['first', 'edge'], nights: [night(1)] });
      phone.bonks += 7;
      pc.leave(node, 3000);
      pc.ram += 4;
      level(server, ...(first ? [phone, pc] : [pc, phone]));
      for (const x of [pc, phone]) {
        expect(x.all).toMatchObject({ era: 3000, since: 1000, owned: node ? ['n1-port1'] : [], stock: {}, score: 5000, metres: 60, runs: [run(1), run(2)], done: ['edge', 'first'], nights: [night(1)] });
        expect([x.ram, x.bonks]).toEqual([4, 60]);
        expect(x.all.path[PORT]).toBe(2);
        expect(x.all.path[ALIGN]).toBe(1);
        expect(x.all.path[1 + (ROBOT as readonly string[]).indexOf('hoist')]).toBe(1); // What the other one had bought counts for the best robot.
      }
    }
  });
}

test('of two devices that leave the node offline, the later one counts, and they do not mix', () => {
  for (const [a, b, node] of [[2000, 3000, 0], [3000, 2000, 1]] as const) {
    const { server, pc, phone } = pair();
    pc.leave(1, a);
    pc.ram += 11;
    pc.all.owned.push('n1-servo1');
    phone.leave(0, b);
    phone.ram += 6;
    phone.all.owned.push('servo1');
    level(server, pc, phone);
    for (const x of [pc, phone]) expect([x.ram, x.bonks, x.all.era, nodeOf(x.all.owned), x.all.owned.length]).toEqual([node ? 11 : 6, 53, 3000, node, node ? 2 : 1]);
  }
  expect(nextEra(1000)).toBeGreaterThan(1.7e12); // A time, so two devices do not get the same.
  expect(nextEra(8e13)).toBe(8e13 + 1); // Whatever the clock says.
});

test('a device with the released version keeps the node, and what it buys there does not count', () => {
  const { server, pc, phone } = pair(released);
  pc.leave(1, 2000);
  level(server, pc, phone);
  expect([phone.ram, phone.all.owned]).toEqual([0, ['n1-port1']]);
  // It sells the upgrades of the first node, at their prices.
  phone.all.owned = [...phone.all.owned, 'servo1', 'laser1'];
  phone.all.stock = { laser: 4 };
  phone.ram += 5;
  level(server, pc, phone);
  expect(nodeOf(pc.all.owned)).toBe(1);
  expect(upgradesOf(pc.all.owned)).toEqual(['port1']);
  expect(Object.keys(pc.all.stock)).not.toContain('nalaser');
  expect(pc.all.path[PORT]).toBe(2);
  expect(pc.ram).toBe(5);
  // The same if it was offline, with more RAM and upgrades of before.
  const other = pair(released);
  other.phone.ram += 1000;
  other.phone.all.owned = [...other.phone.all.owned, 'hoist1'];
  other.pc.leave(1, 2000);
  level(other.server, other.phone, other.pc);
  expect([other.pc.ram, other.phone.ram]).toEqual([0, 0]);
  expect(upgradesOf(other.pc.all.owned)).toEqual(['port1']);
});

test('starting over after leaving a node takes everything, on all devices', () => {
  for (const known of [true, false]) {
    const { server, pc, phone } = pair();
    pc.leave(1, 2000);
    if (known) level(server, pc, phone);
    pc.reset(3000);
    phone.ram += 40;
    phone.all.score = 9999;
    level(server, phone, pc);
    for (const x of [pc, phone]) {
      expect([x.ram, x.bonks, x.all.era, x.all.since, x.all.score]).toEqual([0, 0, 3000, 3000, 0]);
      expect(x.known).not.toHaveProperty('path');
      expect([x.known!.owned, x.known!.runs]).toEqual([[], []]);
    }
  }
});

test('whatever the devices do and in whatever order they sync, they end on one node, with no RAM but what was earned there', () => {
  const d = dice(9);
  for (let i = 0; i < 150; i++) {
    const server = new Server(), old = d.next() < 0.4, devices = [current, current, old ? released : current].map((v, j) => new Device(v, device(j)));
    let era = 1001, at = 0;
    const earned: Record<number, number> = {};
    for (const x of devices) x.bonks++; // The released version lists itself again and again as long as it has added nothing.
    server.put(0, text(devices[0].collect()));
    for (const x of devices) x.sync(server);
    for (let step = 0; step < 30; step++) {
      const x = d.one(devices), before = x.ram;
      if (d.next() < 0.15 && x.version !== released) x.leave(d.upTo(1), ++era);
      else {
        x.play(d, at++);
        earned[x.all.era] = (earned[x.all.era] ?? 0) + x.ram - before;
      }
      if (d.next() < 0.5) x.sync(server);
    }
    settle(d, server, devices);
    const [a, b] = devices;
    a.load(server);
    b.load(server);
    expect(only(b.known!, NEVER_LEFT_OUT)).toEqual(only(a.known!, NEVER_LEFT_OUT));
    expect(b.known!.path).toEqual(a.known!.path);
    expect(new Set(devices.map((x) => x.all.era)).size).toBe(1);
    for (const x of devices) expect(x.ram, `${i}`).toBe(earned[a.all.era] ?? 0);
    expect(devices.some((x) => x.sync(server))).toBe(false);
  }
});

const everything = (devices: number, runs = 60) => ({
  era: 1000, since: 1000, devices: Object.fromEntries(Array.from({ length: devices }, (_, i) => [device(i + 100), [123_456, 123_456] satisfies Share])), owned: OWNED, done: DONE,
  stock: Object.fromEntries(STOCK_IDS.map((id) => [id, 29])), score: 1_234_567, metres: 88.12345678901234, streak: 1234,
  runs: Array.from({ length: runs }, (_, i) => [T + i * 86_400_123, 1_234_567 - i, 100, 12_345, 123_456, 40]), throws: Array.from({ length: 10 }, (_, i) => [T + i, 88.12345678901234 - i]), streaks: Array.from({ length: 10 }, (_, i) => [T + i, 1234 - i]),
  settings: { volume: [0.55, T], hideTips: [false, T], camera: ['overview', T], name: ['W'.repeat(16), T], country: ['IL', T], board: ['x'.repeat(22), T], freshTold: [false, T] },
});

test('devices become level when there are more of them than all runs have room for, whatever each has itself', () => {
  const d = dice(6);
  for (let i = 0; i < 100; i++) {
    // The released version sends only what fits with all runs.
    const old = i % 4 === 0, server = new Server(), count = old ? 11 : 20 + d.upTo(28);
    const devices = [current, current, old ? released : later].map((v, j) => new Device(v, device(j), { runs: d.list(d.upTo(40), (n) => run(100 * j + n)) as RunRow[] }));
    server.put(0, text(clean(everything(count))));
    expect(server.stored).toBe(1);
    devices.forEach((x, j) => x.join(server, device(j)));
    for (let step = 0; step < 12; step++) {
      const x = d.one(devices);
      x.ram++;
      x.all.runs = [...x.all.runs, run(1000 + step)];
      if (d.next() < 0.6) x.sync(server);
    }
    settle(d, server, devices);
    expect(JSON.parse(server.text).runs.length).toBeLessThanOrEqual(25);
    expect(total(clean(JSON.parse(server.text)).devices)[0]).toBe(count * 123_456 + 12);
    for (const x of devices) expect(x.ram).toBe(count * 123_456 + 12);
    for (const x of devices.slice(0, 2)) expect(x.all.runs.length).toBeGreaterThan(x.known!.runs.length); // Its own are all still there.
  }
});

test('devices also become level with a save that was forged', () => {
  const d = dice(7);
  let tried = 0;
  for (let i = 0; i < 200; i++) {
    const server = new Server(), devices = [current, current, later].map((v, j) => new Device(v, device(j)));
    const start = forged(d);
    if (least(start) > ROOM - 600 || !server.put(0, text(start))) continue;
    tried++;
    for (const [j, x] of devices.entries()) {
      x.join(server, device(j));
      x.play(d, j);
    }
    settle(d, server, devices);
  }
  expect(tried).toBeGreaterThan(50);
});

test('the longest nights are kept, and of two that were as long the one with more zombies', () => {
  const nights = [[T, 60, 9], [T + 1, 60, 12], [T + 2, 90, 1], ...Array.from({ length: 9 }, (_, i) => [T + 10 + i, 100 + i, 5])];
  expect(clean({ nights }).nights!.map((n) => n[1])).toEqual([108, 107, 106, 105, 104, 103, 102, 101, 100, 90]);
  expect(clean({ nights: nights.slice(0, 3) }).nights).toEqual([[T + 2, 90, 1], [T + 1, 60, 12], [T, 60, 9]]);
  for (const odd of [undefined, [], 'x', [[T, 'x']], [[T, 1e9, 1e9]]]) expect(clean({ nights: odd }), String(odd)).not.toHaveProperty('nights');
  // Starting over takes them along with the rest.
  expect(merge(clean({ era: 1000, nights }), clean({ era: 1001 }))).not.toHaveProperty('nights');
});

test('a device that has added nothing takes no room, and loses nothing however late it comes back', () => {
  const server = new Server(), pc = new Device(current, device(0)), phone = new Device(current, device(1)), tablet = new Device(released, device(2));
  pc.ram = 100;
  server.put(0, text(pc.collect()));
  phone.join(server, device(1));
  expect(phone.sync(server)).toBe(false); // So a new device alone sends nothing.
  // Left and joined again and again: what it has is there already.
  for (let i = 0; i < 100; i++) {
    phone.join(server, device(200 + i));
    phone.sync(server);
  }
  expect(Object.keys(phone.known!.devices)).toEqual([device(0)]);
  // It plays offline, while the others go on.
  phone.ram += 7;
  pc.ram += 30;
  pc.sync(server);
  tablet.join(server, device(2));
  expect(tablet.sync(server)).toBe(true); // The released version lists itself at once.
  expect([pc, tablet, pc].map((x) => x.sync(server))).toEqual([false, false, false]);
  expect(phone.sync(server)).toBe(true);
  for (const x of [pc, tablet, phone]) x.sync(server);
  expect([pc.ram, tablet.ram, phone.ram]).toEqual([137, 137, 137]);
  expect([pc, tablet, phone].map((x) => x.sync(server))).toEqual([false, false, false]);
});

test('what can also get shorter never takes more than what is kept free for it, whatever is set', () => {
  const longest: Record<string, string | number | boolean> = {
    volume: 0.30000000000000004, hideTips: false, camera: [...CAMERAS].sort((a, b) => b.length - a.length)[0], name: 'W'.repeat(NAME_LENGTH), country: 'IL', board: 'k'.repeat(22), freshTold: false, night: true,
  };
  // A new setting counts with the longest text that a save takes, until it is listed above.
  const settings = Object.fromEntries(Object.keys(settingsNow()).map((key) => [key, [longest[key] ?? 'W'.repeat(64), key === 'night' ? 1 : T] as [string | number | boolean, number]]));
  const marks = (value: number) => Array.from({ length: 10 }, (_, i) => [T + i, value + i] as [number, number]);
  const { devices, owned, done, stock, ...rest } = clean({ era: T, since: T, score: 99_999_999, metres: 150.12345678901234, streak: 99_999, throws: marks(100.12345678901234), streaks: marks(99_000), settings });
  expect(Object.keys(rest.settings)).toEqual(Object.keys(settings).sort());
  expect(rest.throws).toHaveLength(10);
  expect(new TextEncoder().encode(JSON.stringify(rest)).length).toBeLessThanOrEqual(REST);
});

test('with everything reached, fifty devices fit', async () => {
  const keys = await keysOf(newKey()), sealed = async (n: number) => (await seal(keys, clean(everything(n)))).length;
  expect(clean(everything(2)).runs).toHaveLength(25);
  expect(clean(everything(9)).runs).toHaveLength(22);
  for (let n = 1; n <= 50; n++) expect(await sealed(n), `${n}`).toBeLessThanOrEqual(5_000);
  // The nights take the place of a few runs.
  const nights = Array.from({ length: 12 }, (_, i) => [T + i, 3_600, 99_999 - i]), full = (n: number) => clean({ ...everything(n), nights });
  expect(full(9).nights).toEqual(nights.slice(0, 10));
  expect(full(9).runs.length).toBeGreaterThanOrEqual(15);
  for (let n = 1; n <= 41; n++) expect((await seal(keys, full(n))).length, `${n}`).toBeLessThanOrEqual(5_000);
  await expect(sealed(70)).rejects.toThrow(RangeError);
  // On a later node, where the ids are longer, and with the best levels; the Night Shift is open.
  const later = (n: number) => clean({
    ...everything(n), era: T, since: T, nights, path: [99, ...ROBOT.map(() => 5)], owned: OWNED.map((id) => upgradeId(id, 1)), stock: Object.fromEntries(STOCK_IDS.map((id) => [stockId(id, 1), 29])),
    settings: { ...everything(n).settings, night: [true, 1] },
  });
  expect(later(2).runs.length).toBeGreaterThanOrEqual(12);
  expect(later(5).runs.length).toBeGreaterThanOrEqual(10);
  for (let n = 1; n <= 20; n++) expect((await seal(keys, later(n))).length, `${n}`).toBeLessThanOrEqual(5_000);
  // The backup of a device has no limit.
  expect(clean(everything(70), true).runs).toHaveLength(60);
});
