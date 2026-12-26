import { expect, test } from '@playwright/test';
import { BADGES } from '../../src/badges';
import { STOCK_IDS, WEB } from '../../src/balance';
import { clean, keysOf, merge, newKey, renew, REST, type NightRow, type RunRow, same, type Save, seal, type Share, total } from '../../src/save';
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
const EARLIER = DONE.filter((id) => !/^(k[wtrfpsx]|bl|sv|td|dd|er|su|rh)$/.test(id));
const device = (i: number) => `dabc${String(i).padStart(3, '0')}`;
/** Always the same run for a time, as there is only one. */
const run = (i: number): RunRow => { const d = dice(i); return [T + i * 86_400_123, d.upTo(d.one([90, 9_000, 9_999_999])), 1 + d.upTo(99), d.upTo(12_345), d.upTo(999_999), d.upTo(90)]; };
const night = (i: number): NightRow => { const d = dice(i + 7); return [T + i, 1 + d.upTo(d.one([5, 3599])), 1 + d.upTo(9999)]; };
const NAMES = ['', 'Dana', 'Mr. Wafer-Man 42', 'W'.repeat(64)];

/** A save as the game writes it, of up to so many devices. */
function played(d: Dice, devices = d.one([1, 3, 10, 30, 50])): Save {
  const era = d.one([1000, 1000, 1000, 1001, 1002]), much = d.one([0.1, 0.5, 1]), at = () => T + d.upTo(3);
  const count = () => d.upTo(d.one([0, 9, 999, 999_999]));
  return clean({
    era, since: era === 1000 ? d.one([0, 7, 1000]) : era,
    devices: Object.fromEntries(d.some(d.list(devices, (i) => i), much).map((i) => [device(i), [count(), count()]])),
    owned: d.some(OWNED, much), done: d.some(DONE, much), stock: Object.fromEntries(d.some(STOCK_IDS, much).map((id) => [id, 1 + d.upTo(28)])),
    score: count(), metres: d.next() * 89, streak: count(),
    runs: d.some(d.list(60, run), much), throws: d.some(d.list(14, (i) => [T + i, dice(i).next() * d.one([1, 89])]), much), streaks: d.some(d.list(14, (i) => [T + i, d.upTo(9999)]), much),
    nights: d.next() < 0.5 ? d.some(d.list(14, night), much) : [],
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
    const [a, b] = d.list(2, () => ({ ...played(d, 9), nights: [], done: d.some(EARLIER), era: d.one([0, 1, 999, 1000, 1001]), since: d.one([0, 1, 1000, undefined]), devices: Object.fromEntries(d.some(d.list(9, (j) => [device(j), [d.upTo(3) * 123_456, d.upTo(3) * 12_345]]))) }) as Save);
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
    const own = all.era === this.all.era ? this.all.runs.filter((r: RunRow) => !all.runs.some((o) => o[0] === r[0])) : [];
    this.all = { ...this.all, ...all, runs: [...own, ...all.runs] };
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
  /** Something is reached here. */
  play(d: Dice, at: number) {
    this.ram += d.upTo(90);
    this.bonks += d.upTo(9);
    const { all } = this;
    all.runs = [...all.runs, run(at)];
    all.owned = [...new Set([...all.owned ?? [], d.one(OWNED)])];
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
    const old = i % 4 === 0, server = new Server(), count = old ? 11 : 20 + d.upTo(30);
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
    volume: 0.30000000000000004, hideTips: false, camera: [...CAMERAS].sort((a, b) => b.length - a.length)[0], name: 'W'.repeat(NAME_LENGTH), country: 'IL', board: 'k'.repeat(22), freshTold: false,
  };
  // A new setting counts with the longest text that a save takes, until it is listed above.
  const settings = Object.fromEntries(Object.keys(settingsNow()).map((key) => [key, [longest[key] ?? 'W'.repeat(64), T] as [string | number | boolean, number]]));
  const marks = (value: number) => Array.from({ length: 10 }, (_, i) => [T + i, value + i] as [number, number]);
  const { devices, owned, done, stock, ...rest } = clean({ era: 1002, since: 1001, score: 99_999_999, metres: 150.12345678901234, streak: 99_999, throws: marks(100.12345678901234), streaks: marks(99_000), settings });
  expect(Object.keys(rest.settings)).toEqual(Object.keys(settings).sort());
  expect(rest.throws).toHaveLength(10);
  expect(new TextEncoder().encode(JSON.stringify(rest)).length).toBeLessThanOrEqual(REST);
});

test('with everything reached, fifty devices fit', async () => {
  const keys = await keysOf(newKey()), sealed = async (n: number) => (await seal(keys, clean(everything(n)))).length;
  expect(clean(everything(2)).runs).toHaveLength(25);
  expect(clean(everything(9)).runs).toHaveLength(23);
  for (let n = 1; n <= 50; n++) expect(await sealed(n), `${n}`).toBeLessThanOrEqual(5_000);
  // The nights take the place of a few runs.
  const nights = Array.from({ length: 12 }, (_, i) => [T + i, 3_600, 99_999 - i]), full = (n: number) => clean({ ...everything(n), nights });
  expect(full(9).nights).toEqual(nights.slice(0, 10));
  expect(full(9).runs.length).toBeGreaterThanOrEqual(15);
  for (let n = 1; n <= 42; n++) expect((await seal(keys, full(n))).length, `${n}`).toBeLessThanOrEqual(5_000);
  await expect(sealed(70)).rejects.toThrow(RangeError);
  // The backup of a device has no limit.
  expect(clean(everything(70), true).runs).toHaveLength(60);
});
