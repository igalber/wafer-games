import type { SpecialKind } from './wafer';

/* Difficulty of Zombie attack, and the upgrades, which count in every mode. */

/** World units in a metre. Here and not in fab.ts, as the server uses this file too, which must not load Three.js. */
export const UNITS_PER_M = 5;

/** What the fab did to them. */
export type ZombieKind = 'walker' | 'toxic' | 'radiated' | 'frozen' | 'plasma' | 'shocked' | 'saboteur' | 'boss';
/** color is their glow and goo. */
export const KINDS: Record<ZombieKind, { hp: number; pace: number; score: number; color: number }> = {
  walker: { hp: 1, pace: 1, score: 1, color: 0xb0182a },
  /** Chemical spill. */
  toxic: { hp: 1, pace: 1.1, score: 1.2, color: 0x74ff2e },
  /** Implanter radiation: overcharged and fast. */
  radiated: { hp: 1, pace: 1.7, score: 1.5, color: 0xffd21f },
  /** Liquid nitrogen: slow, and the ice takes a hit. */
  frozen: { hp: 2, pace: 0.8, score: 2, color: 0x9fe8ff },
  /** Etch plasma: big and tough. */
  plasma: { hp: 3, pace: 0.75, score: 3, color: 0xd040ff },
  /** High voltage: zigzags. */
  shocked: { hp: 1, pace: 1.35, score: 2, color: 0x3ad0ff },
  /** Goes for the ionizer first; see RAID. */
  saboteur: { hp: 1, pace: 1.1, score: 2, color: 0xff7a1a },
  boss: { hp: 1, pace: 1, score: 20, color: 0xff5a1f },
};
/** From which wave each kind shows up, its share then, what it gains per wave, and its largest share. Walkers make up the rest. */
const MIX: [ZombieKind, number, number, number, number][] = [
  ['toxic', 2, 0.25, 0, 0.25],
  ['radiated', 4, 0.08, 0.03, 0.22],
  ['frozen', 5, 0.08, 0.02, 0.16],
  ['plasma', 6, 0.06, 0.02, 0.2],
  ['shocked', 7, 0.08, 0.02, 0.15],
];
export function kindFor(wave: number): ZombieKind {
  let r = Math.random();
  for (const [kind, from, share, growth, most] of MIX) {
    if (wave >= from && (r -= Math.min(most, share + growth * (wave - from))) < 0) return kind;
  }
  return 'walker';
}
/** Every 10th wave is a boss fight, and every 5th from wave 20 on. */
const BOSS_EVERY = 10, BOSS_RUSH = { from: 20, every: 5 };
export const isBossWave = (n: number) => n % (n > BOSS_RUSH.from ? BOSS_RUSH.every : BOSS_EVERY) === 0;
/** Up to this wave the crowd and its speed grow quickly, then hardly any more: the kinds of zombies, the ambushes and the bosses make it harder instead. count and speed: what each further wave adds. */
const STEADY = { from: 8, count: 1, speed: 0.02 };
/** The first waves are easier for players who have never got past wave `until`. For each of these waves: what is left of the crowd and of its speed, and how much longer the next zombie takes. */
export const GENTLE = { until: 5, crowd: [0.6, 0.6, 0.6, 0.75, 0.9], speed: [0.7, 0.7, 0.75, 0.85, 0.95], gap: [1.8, 1.8, 1.7, 1.4, 1.1] };
/** Makes everyone walk faster, bosses included. */
const HURRY = 1.2;

/** The technology nodes on which Zombie attack can be played, one after the other. A place in this list is saved and sent, so only add at the end. The first is the game as it is without nodes.
    count, speed: times the zombies of a wave and their pace, bosses included in the pace only; tough: the share of zombies that take one more hit, bosses aside; price: times the prices; score: times the points. */
export const NODES = [
  { name: '28 nm', count: 1, speed: 1, tough: 0, price: 1, score: 1 },
  { name: '14 nm', count: 1.1, speed: 1.05, tough: 0.15, price: 1.25, score: 2 },
];
/** What something costs on a node, in whole GB. */
export const priceOf = (gb: number, node: number) => Math.round(gb * NODES[node].price);
/** Nothing mentions nodes before this wave has been cleared once. */
export const NODES_FROM = 20;
/** Whoever has cleared this wave on a node may move to the next one. */
export const SHRINK_FROM = 30;
/** The upgrade that a player owns from the start on every node but the first. */
export const KEPT = 'port1';

/** Zombies in a wave, seconds between them, and walking speed in units per second. A boss brings a smaller crowd. */
export const wavePlan = (n: number, gentle = false, node = 0) => {
  const more = Math.max(0, n - STEADY.from), m = n - more, boss = isBossWave(n);
  const ease = (by: number[]) => (gentle ? by[n - 1] ?? 1 : 1);
  return {
    count: Math.floor((3 + 2 * m + Math.floor(m * m * 0.2) + STEADY.count * more) * (boss ? 0.4 : 1) * ease(GENTLE.crowd) * NODES[node].count),
    interval: 3 * 0.86 ** (m - 1) * (boss ? 2.5 : 1) * ease(GENTLE.gap),
    speed: HURRY * (4.5 + 0.17 * (m - 1) + STEADY.speed * more) * ease(GENTLE.speed) * NODES[node].speed,
  };
};
/** How some get in behind the ionizer, which then never slows them: up through the raised floor, or down from the ceiling. */
export type Way = 'floor' | 'ceiling';
/** time: seconds until they walk, in which the player is warned. from, to: where, between the ionizer and the safety devices. */
export const ENTRY: Record<Way, { wave: number; time: number; from: number; to: number }> = {
  floor: { wave: 25, time: 1.5, from: -37, to: -30 },
  ceiling: { wave: 35, time: 1.6, from: -37, to: -30 },
};
/** The ways in that are open in a wave, and the seconds between two who take them. They are part of the wave's count. */
export const sneakPlan = (n: number) => ({
  ways: (Object.keys(ENTRY) as Way[]).filter((way) => n >= ENTRY[way].wave),
  gap: Math.max(2.5, 6 - 0.12 * (n - ENTRY.floor.wave)),
});
/** The fast ones would leave no time to react, and the big ones do not fit through a tile. */
export const canSneak = (kind: ZombieKind) => kind === 'walker' || kind === 'toxic' || kind === 'frozen';
/** Saboteurs come from this wave on, and only for those who own the ionizer. time: seconds one hammers at it until it is out for the rest of the wave; blow: seconds from one blow to the next; stand: units before its line where it stops. */
export const RAID = { from: 15, time: 6, blow: 1, stand: 2.2 };
/** Which of the `count` zombies of a wave, or of a surge of the night, are saboteurs, counted from 0: two at first, one more every 10 waves, spread evenly. They take the place of others, so there are no more than without them. */
export const raidPlan = (n: number, count: number, ionizer: boolean) => {
  const raiders = ionizer && n >= RAID.from ? Math.min(4, 2 + Math.floor((n - RAID.from) / 10)) : 0;
  return Array.from({ length: raiders }, (_, i) => Math.floor(((i + 0.5) * count) / raiders));
};
/** The time between two zombies is the interval times something from the first to the second of these. */
export const SPREAD = [0.6, 1.4];
/** Seconds between two waves. */
export const PAUSE = 3;
/** In the order they come, by rank: waves 10, 20, 25, 30, 35 and 40. After the last one it starts over. */
export const BOSSES = ['Tool Owner', 'Shift Manager', 'Line Manager', 'Fab Manager', 'Fab Director', 'The Auditor'] as const;
/** look: its place in BOSSES. calls: how many zombies it calls in each time it loses a third of its health; every third of them takes one of the ways that are open by then, in turn. */
export const bossPlan = (n: number, node = 0) => {
  const before = n > BOSS_RUSH.from ? BOSS_RUSH.from / BOSS_EVERY + (n - BOSS_RUSH.from) / BOSS_RUSH.every - 1 : n / BOSS_EVERY - 1;
  const look = before % BOSSES.length, might = n / BOSS_EVERY;
  // Past wave 30 health and speed grow slowly, as the ambushes come on top.
  const first = Math.min(might, 3), more = might - first;
  return { name: BOSSES[look], look, hp: Math.round(34 * first ** 1.4 + 8 * more), speed: HURRY * (3.1 + 0.5 * first + 0.2 * more) * NODES[node].speed, calls: Math.floor(3 + 2 * might) };
};
/** GB of RAM in a wave, shared among its zombies; those whom a boss calls in bring none. So a weapon that drops a whole crowd is not worth more than the wave. */
export const waveRam = (n: number) => 15 + 12 * Math.min(n, 10);
/** GB for a boss, on top of its wave. */
export const BOSS_RAM = 60;

/* ---------- Night Shift ---------- */

/** Night Shift: one endless run instead of waves. The crowd comes in surges with a lull after each, and only ever gets worse, so that every run ends.
    What counts in waves elsewhere goes by `turn` here, the seconds from one surge to the next: weapons that reload by waves, and each safety device after it has struck. */
export const NIGHT = {
  /** Can be chosen once the boss of this wave has been beaten. */
  opens: BOSS_EVERY,
  turn: 40, lull: 10,
  /** The first boss, and seconds from one to the next: each comes with a lull. While one still stands the next one waits, and then for `rest` more. hp: their share of the health they have in the waves, as the crowd does not wait for them. */
  boss: { first: 110, every: 120, rest: 10, hp: 0.7 },
};
/** The night after so many seconds. level: the wave whose kinds of zombies and ways in there are; interval and speed as in `wavePlan`; ram: GB that a second brings, shared among those who come in, the same on every node. */
export function nightPlan(t: number, node = 0) {
  const minutes = t / 60, surge = Math.floor(t / NIGHT.turn) + 1, into = t % NIGHT.turn, lull = into >= NIGHT.turn - NIGHT.lull;
  return {
    surge, lull, into: into / NIGHT.turn,
    level: Math.floor(8 + 5 * minutes),
    interval: (lull ? 3 : 1) / (0.42 + 0.14 * minutes + 0.018 * minutes ** 2) / NODES[node].count,
    speed: HURRY * (5 + 0.2 * minutes) * NODES[node].speed,
    ram: 1.5 + 0.35 * minutes,
  };
}
/** The bosses of the night come by rank too, and get stronger as in the waves where they belong. n starts at 0; gives the wave. */
export const nightBoss = (n: number) => (n ? BOSS_RUSH.from + BOSS_RUSH.every * (n - 1) : BOSS_EVERY);

/** Score for a zombie dropped at this distance (world units): 10, plus 1 per metre. */
export const reward = (distance: number) => 10 + Math.round(distance / UNITS_PER_M);

/** A wafer to the head multiplies the score and the damage, but not the RAM. */
export const HEADSHOT = 2;

/* ---------- Upgrade web ---------- */

export type GuardId = 'curtain' | 'bar' | 'mat';
export type TrackId =
  | 'port' | 'hoist' | 'auto' | 'servo' | 'toss' | 'arm' | 'align' | 'yield'
  | 'wafer' | 'explosive' | 'blast' | 'ricochet' | 'sic' | 'taiko' | 'mask' | 'taikomask'
  | 'xquota' | 'aquota' | 'squota' | 'tquota' | 'power' | 'vacuum' | 'cda'
  | 'laser' | 'xray' | 'spot' | 'litho' | 'stage' | 'cryo' | 'emo' | 'standby' | 'lock' | 'relock' | 'killall'
  | 'ionizer' | GuardId;
/** What can be upgraded. Every node of the web adds one level to a track; gives has one line per level. about says what a new thing does, and is shown with its first level only. titles: for levels with a name of their own. */
export const TRACKS: Record<TrackId, { name: string; about?: string; gives: string[]; titles?: string[] }> = {
  port: { name: 'Load port', gives: ['2 load ports', '3 load ports', '4 load ports'] },
  hoist: { name: 'Host script', gives: ['Hoists run 30% faster', 'Hoists run 60% faster', 'Hoists run 100% faster', 'Hoists run 140% faster', 'Hoists run 180% faster'] },
  auto: { name: 'Host server', gives: ['FOUPs dock themselves', 'FOUPs also open themselves'] },
  servo: { name: 'Arm speed', gives: ['20% faster', '40% faster', '65% faster', '100% faster', '140% faster', '180% faster'] },
  toss: { name: 'Toss speed', gives: ['15% faster', '30% faster', '45% faster', '60% faster'] },
  arm: { name: 'Second arm', gives: ['Holds a spare wafer'] },
  align: { name: 'Aligner', gives: ['Stronger aim correction', 'Even stronger aim correction', 'Strongest aim correction'] },
  yield: { name: 'RAM yield', gives: ['25% more RAM', '50% more RAM', 'Twice the RAM'] },
  wafer: { name: 'Silicon', gives: ['Bigger than 200 mm, so it hits wider', 'Aims better than a blanket wafer'], titles: ['300 mm wafer', 'Patterned wafer'] },
  explosive: { name: 'GaN wafer', about: 'Blows up on impact.', gives: ['6 in a FOUP', '8 in a FOUP', '10 in a FOUP'] },
  blast: { name: 'Bigger blast', gives: ['20% wider', '45% wider'] },
  ricochet: { name: 'AlTiC wafer', about: 'Bounces on to two more zombies.', gives: ['8 in a FOUP', '12 in a FOUP'] },
  sic: { name: 'Silicon carbide', about: 'Cuts through everyone in its path.', gives: ['6 in a FOUP', '10 in a FOUP'] },
  taiko: { name: 'TAIKO wafer', about: 'Flies a curve, like your swipe.', gives: ['12 in a FOUP', '18 in a FOUP'] },
  mask: { name: 'Reflective mask', gives: ['Silicon bounces off the floor once'] },
  taikomask: { name: 'Reflective mask', gives: ['TAIKO bounces off the floor once'] },
  xquota: { name: 'GaN quota', gives: ['Own up to 10 FOUPs', 'Own up to 20 FOUPs', 'Own up to 30 FOUPs'] },
  aquota: { name: 'AlTiC quota', gives: ['Own up to 10 FOUPs', 'Own up to 20 FOUPs'] },
  squota: { name: 'SiC quota', gives: ['Own up to 10 FOUPs', 'Own up to 20 FOUPs'] },
  tquota: { name: 'TAIKO quota', gives: ['Own up to 10 FOUPs', 'Own up to 20 FOUPs'] },
  power: { name: 'Power quota', gives: ['Own up to 10 power supplies', 'Own up to 15 power supplies', 'Own up to 20 power supplies'] },
  vacuum: { name: 'Vacuum quota', gives: ['Own up to 10 vacuum pumps', 'Own up to 15 vacuum pumps', 'Own up to 20 vacuum pumps'] },
  cda: { name: 'LN2 quota', gives: ['Own up to 10 LN2 tanks', 'Own up to 15 LN2 tanks', 'Own up to 20 LN2 tanks'] },
  laser: { name: 'Laser beam', about: 'Burns down three zombies.', gives: ['20 s reload', '15 s reload', '11 s reload'], titles: ['Laser: 1064 nm', 'Laser: 532 nm', 'Laser: 355 nm'] },
  xray: { name: 'X-ray beam', about: 'Drops everyone in the beam.', gives: ['0.4 m, 40 s reload', '0.7 m wide, 32 s reload', '1 m wide, 24 s reload', '1.3 m wide', '1.6 m wide', 'Half the corridor, 2 m'],
    titles: ['X-ray: Cu, 8 keV', 'X-ray: Cu rotating anode', 'X-ray: Mo, 17 keV', 'X-ray: Mo rotating anode', 'X-ray: W, 59 keV', 'X-ray: W rotating anode'] },
  spot: { name: 'Small spot', gives: ['X-ray takes 15 health from a boss, not 9', 'X-ray takes 24 health from a boss'] },
  litho: { name: 'Litho scanner', about: 'Drops all zombies, one by one.', gives: ['Every 10 waves', 'Scans twice as fast'] },
  stage: { name: 'Litho reload', gives: ['Ready after 7 waves', 'Ready after 5 waves'] },
  cryo: { name: 'Deep chill', about: 'Slows every zombie.', gives: ['Lasts 8 s, 45 s reload', 'Lasts 14 s, 35 s reload'] },
  emo: { name: 'EMO', about: 'Stops every zombie where it is.', gives: ['For 10 s', 'Stops them for 15 s', 'Stops them for 20 s'] },
  standby: { name: 'EMO reset', gives: ['Ready after 2 waves, not 3'] },
  lock: { name: 'Target lock', about: 'Every toss is a headshot.', gives: ['For 8 s', 'Lasts 12 s', 'Lasts 16 s'],
    titles: ['Target lock: 7 nm GPU', 'Target lock: 5 nm GPU', 'Target lock: 3 nm GPU'] },
  relock: { name: 'GPU cooling', gives: ['Target lock is ready after 3 waves, not 5'] },
  killall: { name: 'Kill All', about: 'Drops everyone at once.', gives: ['Once per run'] },
  ionizer: { name: 'Ionizer', about: 'Slows all who pass it.', gives: ['35% slower, bosses 15%'] },
  curtain: { name: 'Light curtain', gives: ['Drops one zombie per wave'] },
  bar: { name: 'Protective bar', gives: ['Drops one zombie per wave'] },
  mat: { name: 'Safety mat', gives: ['Drops one zombie per wave'] },
};

/** Tracks that count in Zombie attack only. The rest belong to the robot and its ports, and count in every mode. */
export const ZOMBIES_ONLY: ReadonlySet<TrackId> = new Set<TrackId>(['yield', 'wafer', 'explosive', 'blast', 'ricochet', 'sic', 'taiko', 'mask', 'taikomask', 'xquota', 'aquota', 'squota', 'tquota', 'power', 'vacuum', 'cda',
  'cryo', 'laser', 'xray', 'spot', 'litho', 'stage', 'emo', 'standby', 'lock', 'relock', 'killall', 'ionizer', 'curtain', 'bar', 'mat']);
/** The others, in the order in which their best levels are saved, so only add at the end. */
export const ROBOT = ['port', 'hoist', 'auto', 'servo', 'toss', 'arm', 'align'] as const satisfies readonly TrackId[];

/** track and number make the id that is saved, so keep them stable. price is in GB. */
export type WebNode = { id: string; track: TrackId; price: number; next: WebNode[] };
const node = (id: string, price: number, ...next: WebNode[]): WebNode => ({ id, track: id.replace(/\d+$/, '') as TrackId, price, next });
/** Levels of one track, one after the other. */
const line = (track: string, from: number, ...prices: number[]): WebNode[] =>
  prices.reduceRight<WebNode[]>((next, price, i) => [node(`${track}${from + i}`, price, ...next)], []);
/**
 * The web grows from one node; buying a node reveals the ones after it. The levels of a track always come in their order.
 * A wafer or an ability opens three branches: its effect, its quota or reload, and the next one of its kind.
 */
export const WEB = node('servo1', 8,
  node('port1', 24,
    node('hoist1', 32,
      ...line('port', 2, 128, 384),
      ...line('auto', 1, 64, 256),
      ...line('hoist', 2, 96, 256, 448, 512)),
    node('servo2', 48,
      ...line('servo', 3, 128, 384, 512, 640),
      node('toss1', 24,
        ...line('toss', 2, 64, 192, 640),
        ...line('align', 1, 64, 160, 256),
        ...line('yield', 1, 48, 192, 512)),
      node('arm1', 128)),
    node('curtain1', 96, node('ionizer1', 160, node('bar1', 192, node('mat1', 320))))),
  node('wafer1', 16, node('wafer2', 48), node('explosive1', 32,
    node('blast1', 64, node('blast2', 256, ...line('explosive', 2, 160, 448))),
    ...line('xquota', 1, 64, 128, 256),
    node('ricochet1', 64,
      node('ricochet2', 160),
      ...line('aquota', 1, 48, 128),
      node('mask1', 96,
        node('taiko1', 128,
          node('taikomask1', 192, node('taiko2', 256)),
          ...line('tquota', 1, 64, 160),
          node('sic1', 192,
            node('sic2', 320),
            ...line('squota', 1, 96, 192))))))),
  node('laser1', 64,
    ...line('laser', 2, 160, 384),
    ...line('power', 1, 48, 128, 256),
    node('cryo1', 160,
      node('cryo2', 320),
      ...line('cda', 1, 80, 160, 256),
      node('emo1', 192,
        ...line('emo', 2, 256, 512),
        node('standby1', 320),
        node('xray1', 224,
          node('xray2', 320, ...line('xray', 3, 512, 576, 640, 768), ...line('spot', 1, 192, 448)),
          ...line('vacuum', 1, 96, 192, 320),
          node('lock1', 224,
            ...line('lock', 2, 288, 512),
            node('relock1', 320),
            node('litho1', 448,
              node('litho2', 768),
              ...line('stage', 1, 384, 640),
              node('killall1', 1536))))))));

/* ---------- Storeroom ---------- */

/** What is bought in advance and kept: FOUPs of special wafers, and supplies for the weapons. Each can be used once in every run. */
export type SupplyId = 'laser' | 'xray' | 'cryo';
export type StockId = SpecialKind | SupplyId;
/** The first of each comes free with the wafer or weapon. price in GB, for one more. most: how many can be owned, by the level of the quota. */
export const STOCK: Record<StockId, { name: string; price: number; quota: TrackId; most: number[] }> = {
  explosive: { name: 'GaN FOUP', price: 90, quota: 'xquota', most: [5, 10, 20, 30] },
  ricochet: { name: 'AlTiC FOUP', price: 70, quota: 'aquota', most: [5, 10, 20] },
  sic: { name: 'SiC FOUP', price: 110, quota: 'squota', most: [5, 10, 20] },
  taiko: { name: 'TAIKO FOUP', price: 70, quota: 'tquota', most: [5, 10, 20] },
  laser: { name: 'Power supply', price: 70, quota: 'power', most: [5, 10, 15, 20] },
  xray: { name: 'Vacuum pump', price: 110, quota: 'vacuum', most: [5, 10, 15, 20] },
  cryo: { name: 'LN2 tank', price: 90, quota: 'cda', most: [5, 10, 15, 20] },
};
export const STOCK_IDS = Object.keys(STOCK) as StockId[];
/** How often a weapon can be used with one supply. */
export const SHOTS: Record<SupplyId, number> = { laser: 6, xray: 4, cryo: 2 };

/* What the levels do. Index 0 is without the upgrade. */
export const HOIST_PACE = [1, 1.3, 1.6, 2, 2.4, 2.8];
export const SERVO_PACE = [1, 1.2, 1.4, 1.65, 2, 2.4, 2.8];
export const TOSS_BOOST = [1, 1.15, 1.3, 1.45, 1.6];
/** Largest correction to a throw, in radians. */
export const ASSIST = [0.07, 0.12, 0.18, 0.24];
/** The same for Olympics, where it serves to avoid people, along a corridor that takes far smaller angles. */
export const SWERVE = [0, 0.03, 0.06, 0.09];
/** dwell: seconds the laser needs for each of its targets. */
export const LASER = { targets: 3, reload: [0, 20, 15, 11], dwell: 0.22, range: 90 };
/** half: units from the middle of the beam to its edge, the same all the way. boss: health it takes from a boss, by the level of the small spot. */
export const XRAY = { burst: 0.35, reload: [0, 40, 32, 24, 24, 24, 24], half: [0, 0.4, 0.7, 1, 1.3, 1.6, 2].map((m) => (m * UNITS_PER_M) / 2), range: 80, boss: [9, 15, 24] };
/** each: seconds per zombie, less for a crowd, so that a whole scan never takes longer than most. waves: until it is ready again, by the level of its reload, as for the EMO and the target lock. */
export const LITHO = { each: [0, 0.27, 0.135], most: [0, 6, 3], waves: [10, 7, 5] };
/** Stops everyone who has come in by then for this many seconds. */
export const EMO = { time: [0, 10, 15, 20], waves: [3, 2] };
/** For this many seconds every wafer that is tossed goes for a head, at least this fast, in units per second. */
export const LOCK = { time: [0, 8, 12, 16], waves: [5, 3], speed: 60 };
/** Safety devices: how far down the corridor their lines are. */
export const GUARDS: Record<GuardId, { line: number }> = { curtain: { line: -12 }, bar: { line: -9 }, mat: { line: -6 } };
/** pace: what is left of the speed of those who have passed the line. Adds to the chill. */
export const IONIZER = { line: -40, pace: 0.65, bossPace: 0.85 };
/** Weapons and guards drop any zombie at once, but only take this much health from a boss. A guard also throws it back. */
export const BOSS_HIT = { laser: 9, litho: 12, guard: 5, oht: 9 };
/** Overhead carriers cross the corridor from this wave on, on a rail this far down it, at this pace; gap: seconds from one to the next. */
export const OHT = { wave: 5, lines: [-27.5, -108.5, -189.5], pace: 4.5, gap: [4, 8] as [number, number] };
export const BOSS_THROW = 14;
/** Wafers in a special FOUP. */
export const SPECIAL_LOT: Record<SpecialKind, number[]> = { explosive: [0, 6, 8, 10], ricochet: [0, 8, 12], sic: [0, 6, 10], taiko: [0, 12, 18] };
/** Silicon starts as a blanket wafer of 200 mm. size: its share of 300 mm; wide: units that it hits wider; aim: radians that a pattern adds to the correction of a throw. */
export const SILICON = { size: [2 / 3, 1, 1], wide: [0, 0.25, 0.25], aim: [0, 0, 0.03] };
/** Hits done by a TAIKO wafer, with its thick rim. */
export const TAIKO_HITS = 2;
/** A wafer with a reflective mask: how fast it leaves the floor, which must not take it over a head, and what is left of its speed along it. */
export const MASK = { up: 7, keep: 0.9 };
export const BLAST_R = [9, 10.8, 13];
export const RAM_YIELD = [1, 1.25, 1.5, 2];
/** pace: what is left of their speed. */
export const CHILL = { time: [0, 8, 14], reload: [0, 45, 35], pace: 0.25, bossPace: 0.6 };
export const RICOCHET = { bounces: 2, range: 26, speed: 46 };
