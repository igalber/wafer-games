import type { SpecialKind } from './wafer';

/* Difficulty of Zombie attack, and the upgrades, which count in every mode. */

/** World units in a metre. Here and not in fab.ts, as the server uses this file too, which must not load Three.js. */
export const UNITS_PER_M = 5;

/** What the fab did to them. */
export type ZombieKind = 'walker' | 'toxic' | 'radiated' | 'frozen' | 'plasma' | 'shocked' | 'boss';
/** ram: GB earned for dropping one. color is their glow and goo. */
export const KINDS: Record<ZombieKind, { hp: number; pace: number; score: number; ram: number; color: number }> = {
  walker: { hp: 1, pace: 1, score: 1, ram: 1, color: 0xb0182a },
  /** Chemical spill. */
  toxic: { hp: 1, pace: 1.1, score: 1.2, ram: 1, color: 0x74ff2e },
  /** Implanter radiation: overcharged and fast. */
  radiated: { hp: 1, pace: 1.7, score: 1.5, ram: 2, color: 0xffd21f },
  /** Liquid nitrogen: slow, and the ice takes a hit. */
  frozen: { hp: 2, pace: 0.8, score: 2, ram: 2, color: 0x9fe8ff },
  /** Etch plasma: big and tough. */
  plasma: { hp: 3, pace: 0.75, score: 3, ram: 4, color: 0xd040ff },
  /** High voltage: zigzags. */
  shocked: { hp: 1, pace: 1.35, score: 2, ram: 2, color: 0x3ad0ff },
  boss: { hp: 1, pace: 1, score: 20, ram: 60, color: 0xff5a1f },
};
/** From which wave each kind shows up, its share then, what it gains per wave, and its largest share. Walkers make up the rest. */
const MIX: [ZombieKind, number, number, number, number][] = [
  ['toxic', 2, 0.25, 0, 0.25],
  ['radiated', 4, 0.08, 0.03, 0.22],
  ['frozen', 5, 0.08, 0.02, 0.16],
  ['plasma', 6, 0.06, 0.02, 0.2],
  ['shocked', 7, 0.08, 0.02, 0.15],
];
const sharesIn = (wave: number) => MIX.filter(([, from]) => wave >= from).map(([kind, from, share, growth, most]) => [kind, Math.min(most, share + growth * (wave - from))] as const);
export function kindFor(wave: number): ZombieKind {
  let r = Math.random();
  for (const [kind, share] of sharesIn(wave)) if ((r -= share) < 0) return kind;
  return 'walker';
}
const BOSS_EVERY = 10;
export const isBossWave = (n: number) => n % BOSS_EVERY === 0;
/** From this wave on they gain speed and numbers faster, or a robot with every upgrade would hardly be in danger. */
const LATE = { from: 15, speed: 0.15, crowd: 0.06 };
/** Zombies in a wave, seconds between them, and walking speed in units per second. A boss brings a smaller crowd. */
export const wavePlan = (n: number) => {
  const late = Math.max(0, n - LATE.from + 1), crowd = 1 + LATE.crowd * late;
  return {
    count: Math.floor((3 + 2 * n + Math.floor(n * n * 0.45)) * crowd * (isBossWave(n) ? 0.4 : 1)),
    interval: (Math.max(0.15, 3 * 0.86 ** (n - 1)) / crowd) * (isBossWave(n) ? 2.5 : 1),
    speed: 4.5 + 0.17 * (n - 1) + LATE.speed * late,
  };
};
/** The time between two zombies is the interval times something from the first to the second of these. */
export const SPREAD = [0.6, 1.4];
/** Seconds between two waves. */
export const PAUSE = 3;
/** calls: how many zombies it calls in each time it loses a third of its health. */
export const bossPlan = (n: number) => {
  const nth = n / BOSS_EVERY;
  return { name: ['Shift Manager', 'Fab Director', 'The Auditor'][(nth - 1) % 3], hp: Math.round(34 * nth ** 1.4), speed: 3.1 + 0.5 * nth, calls: 3 + 2 * nth, ram: nth };
};
/** GB of RAM for clearing a wave. */
export const waveBonus = (n: number) => 4 + 4 * n;
/** Score for a zombie dropped at this distance (world units): 10, plus 1 per metre. */
export const reward = (distance: number) => 10 + Math.round(distance / UNITS_PER_M);

/** A wafer to the head multiplies the score, but not the RAM. */
export const HEADSHOT = 2;

/* ---------- Upgrade web ---------- */

export type GuardId = 'curtain' | 'bar' | 'mat';
export type TrackId =
  | 'port' | 'hoist' | 'auto' | 'servo' | 'toss' | 'arm' | 'align' | 'yield'
  | 'explosive' | 'blast' | 'ricochet' | 'sic' | 'taiko' | 'mask' | 'taikomask'
  | 'laser' | 'xray' | 'litho' | 'cryo' | 'killall'
  | 'ionizer' | GuardId;
/** What can be upgraded. Every node of the web adds one level to a track; gives has one line per level. about says what a new thing does, and is shown with its first level only. */
export const TRACKS: Record<TrackId, { name: string; about?: string; gives: string[] }> = {
  port: { name: 'Load port', gives: ['2 load ports', '3 load ports', '4 load ports'] },
  hoist: { name: 'Fast hoist', gives: ['30% faster', '60% faster', '100% faster', '140% faster', '180% faster'] },
  auto: { name: 'Auto load', gives: ['FOUPs dock themselves', 'FOUPs also open themselves'] },
  servo: { name: 'Arm speed', gives: ['20% faster', '40% faster', '65% faster', '100% faster', '140% faster', '180% faster'] },
  toss: { name: 'Toss speed', gives: ['15% faster', '30% faster', '45% faster', '60% faster'] },
  arm: { name: 'Second arm', gives: ['Holds a spare wafer'] },
  align: { name: 'Aligner', gives: ['Stronger aim correction', 'Even stronger aim correction', 'Strongest aim correction'] },
  yield: { name: 'RAM yield', gives: ['25% more RAM', '50% more RAM', 'Twice the RAM'] },
  explosive: { name: 'Explosive wafer', about: 'Blows up on impact.', gives: ['3 in a FOUP', '4 in a FOUP', '5 in a FOUP'] },
  blast: { name: 'Bigger blast', gives: ['20% wider', '45% wider'] },
  ricochet: { name: 'AlTiC wafer', about: 'Bounces on to two more zombies.', gives: ['4 in a FOUP', '6 in a FOUP'] },
  sic: { name: 'Silicon carbide', about: 'Cuts through everyone in its path.', gives: ['3 in a FOUP', '5 in a FOUP'] },
  taiko: { name: 'TAIKO wafer', about: 'Flies a curve, like your swipe.', gives: ['6 in a FOUP', '9 in a FOUP'] },
  mask: { name: 'Reflective mask', gives: ['Silicon bounces off the floor once'] },
  taikomask: { name: 'Reflective mask', gives: ['TAIKO bounces off the floor once'] },
  laser: { name: 'Laser beam', about: 'Burns down three zombies.', gives: ['20 s reload', '15 s reload', '11 s reload'] },
  xray: { name: 'X-ray beam', about: 'Drops everyone in the beam.', gives: ['40 s reload', 'Wider, 32 s reload', 'Widest, 24 s reload'] },
  litho: { name: 'Litho scanner', about: 'Drops all zombies, one by one.', gives: ['60 s reload', 'Twice as fast, 45 s reload'] },
  cryo: { name: 'Deep chill', about: 'Slows every zombie.', gives: ['Lasts 8 s, 45 s reload', 'Lasts 14 s, 35 s reload'] },
  killall: { name: 'Kill All', about: 'Drops everyone at once.', gives: ['180 s reload'] },
  ionizer: { name: 'Ionizer', about: 'Slows all who pass it.', gives: ['35% slower, bosses 15%'] },
  curtain: { name: 'Light curtain', gives: ['Drops one zombie per wave'] },
  bar: { name: 'Protective bar', gives: ['Drops one zombie per wave'] },
  mat: { name: 'Safety mat', gives: ['Drops one zombie per wave'] },
};

/** Tracks that count in Zombie attack only. The rest belong to the robot and its ports, and count in every mode. */
export const ZOMBIES_ONLY: ReadonlySet<TrackId> = new Set<TrackId>(['yield', 'explosive', 'blast', 'ricochet', 'sic', 'taiko', 'mask', 'taikomask', 'cryo', 'laser', 'xray', 'litho', 'killall', 'ionizer', 'curtain', 'bar', 'mat']);

/** track and number make the id that is saved, so keep them stable. price is in GB. */
export type WebNode = { id: string; track: TrackId; price: number; next: WebNode[] };
const node = (id: string, price: number, ...next: WebNode[]): WebNode => ({ id, track: id.replace(/\d+$/, '') as TrackId, price, next });
/**
 * The web grows from one node; buying a node reveals the ones after it, always three or none.
 * A special wafer or weapon must come before its own improvements; the plain speed and count tracks can appear anywhere.
 */
export const WEB = node('servo1', 8,
  node('port1', 24,
    node('toss1', 24, node('curtain1', 96), node('bar1', 192), node('mat1', 320)),
    node('hoist1', 32,
      node('hoist2', 96),
      node('auto1', 64, node('port3', 384), node('auto2', 256), node('hoist3', 256)),
      node('port2', 128)),
    node('servo2', 48,
      node('toss2', 64),
      node('arm1', 128, node('toss3', 192), node('servo4', 384), node('yield2', 192)),
      node('servo3', 128))),
  node('explosive1', 32,
    node('blast1', 64,
      node('taiko1', 96, node('taiko2', 256), node('taikomask1', 192), node('servo6', 512)),
      node('mask1', 192),
      node('hoist5', 512)),
    node('ricochet1', 64,
      node('ricochet2', 160),
      node('sic1', 128,
        node('sic2', 320),
        node('cryo1', 160, node('yield3', 512), node('cryo2', 320), node('blast2', 256)),
        node('explosive3', 448)),
      node('explosive2', 160)),
    node('yield1', 48)),
  node('laser1', 64,
    node('laser2', 160),
    node('xray1', 224,
      node('xray2', 320),
      node('litho1', 448, node('laser3', 384), node('litho2', 768, node('killall1', 1536), node('servo5', 640), node('toss4', 640)), node('xray3', 512)),
      node('align2', 160)),
    node('align1', 64, node('ionizer1', 160), node('align3', 256), node('hoist4', 448))));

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
export const XRAY = { burst: 0.35, reload: [0, 40, 32, 24], halfAngle: [0, 0.24, 0.29, 0.34], range: 80 };
/** each: seconds per zombie, less for a crowd, so that a whole scan never takes longer than most. */
export const LITHO = { reload: [0, 60, 45], each: [0, 0.27, 0.135], most: [0, 6, 3] };
/** The slowest reload of all. It drops bosses too. */
export const KILL_ALL = { reload: [0, 180] };
/** Safety devices: how far down the corridor their lines are. */
export const GUARDS: Record<GuardId, { line: number }> = { curtain: { line: -12 }, bar: { line: -9 }, mat: { line: -6 } };
/** pace: what is left of the speed of those who have passed the line. Adds to the chill. */
export const IONIZER = { line: -40, pace: 0.65, bossPace: 0.85 };
/** Weapons and guards drop any zombie at once, but only take this much health from a boss. A guard also throws it back. */
export const BOSS_HIT = { laser: 9, xray: 9, litho: 12, guard: 5 };
export const BOSS_THROW = 14;
/** Wafers in a special FOUP. */
export const SPECIAL_LOT: Record<SpecialKind, number[]> = { explosive: [0, 3, 4, 5], ricochet: [0, 4, 6], sic: [0, 3, 5], taiko: [0, 6, 9] };
/** Hits done by a TAIKO wafer, with its thick rim. */
export const TAIKO_HITS = 2;
/** A wafer with a reflective mask: how fast it leaves the floor, which must not take it over a head, and what is left of its speed along it. */
export const MASK = { up: 7, keep: 0.9 };
/** How many zombies must drop before the next FOUP of a kind is in stock. A run starts with one of each. */
export const RESTOCK: Record<SpecialKind, number> = { explosive: 20, ricochet: 16, sic: 20, taiko: 16 };
/** Most FOUPs of a kind that are kept in stock. */
export const STOCK_MOST = 2;
export const BLAST_R = [9, 10.8, 13];
export const RAM_YIELD = [1, 1.25, 1.5, 2];
/** pace: what is left of their speed. */
export const CHILL = { time: [0, 8, 14], reload: [0, 45, 35], pace: 0.25, bossPace: 0.6 };
export const RICOCHET = { bounces: 2, range: 26, speed: 46 };

/* ---------- Which FOUP to bring next ---------- */

export type LotKind = 'silicon' | SpecialKind;
/** The last wave in which the best FOUP is pointed out. */
export const ADVICE_UNTIL = 10;
/** With fewer hits than this left to do, a special FOUP is kept for later. */
const FEW = 6;
/** How long a port stands empty between two FOUPs, in the time it takes to toss a wafer. */
const SWAP = 4;
/** Wafers in a silicon FOUP. */
const PLAIN_LOT = 8;
/** What is left of a wave. hp: the health of everyone on the floor but the boss; toSpawn: how many are still to come. */
export type Field = { wave: number; hp: number[]; toSpawn: number; boss: number };
/**
 * The best FOUP for the rest of the wave, given the wafers that are loaded or on their way: the one that does most hits for its time,
 * where silicon does one with each wafer. It looks at the whole wave rather than at who stands where, as a FOUP takes seconds to arrive.
 * specials: the kinds in stock, with their level.
 */
export function bestLot({ wave, hp, toSpawn, boss }: Field, loaded: Record<LotKind, number>, specials: Partial<Record<SpecialKind, number>>, blast: number): LotKind {
  const { speed, interval } = wavePlan(wave);
  const left = hp.length + toSpawn;
  let hits = hp.reduce((sum, h) => sum + h, 0) + toSpawn, tough = hp.filter((h) => h > 1).length;
  for (const [kind, share] of sharesIn(wave)) {
    hits += toSpawn * share * (KINDS[kind].hp - 1);
    if (KINDS[kind].hp > 1) tough += toSpawn * share;
  }
  /** Hits that no wafer is there for yet. */
  const open = hits + boss - loaded.silicon - loaded.explosive - loaded.ricochet - loaded.sic - loaded.taiko;
  if (open < FEW) return 'silicon';
  const each = left ? hits / left : 1;
  /** How many others there are within this many units behind the first one. */
  const behind = (units: number) => Math.min(Math.max(0, left - 1), units / (speed * interval));
  /** Hits done by one wafer. */
  const does: Record<SpecialKind, number> = {
    // Everyone in the blast goes down, whatever their health. The walls cut the circle to about this length.
    explosive: (1 + behind(1.2 * BLAST_R[blast])) * each,
    ricochet: 1 + Math.min(RICOCHET.bounces, behind(0.75 * RICOCHET.range)),
    // Up to three hits on whoever is nearest, who is seldom a tough one, but always three on a boss; and now and then someone behind.
    sic: (boss ? 3 : each) + behind(6) * each,
    // Goes around the others, so it finds the tough ones, as long as there are any.
    taiko: boss ? TAIKO_HITS : 1 + (TAIKO_HITS - 1) * Math.min(1, tough / SPECIAL_LOT.taiko[1]),
  };
  const worth = (wafers: number, hit: number) => Math.min(open, wafers * hit) / (wafers + SWAP);
  let best: LotKind = 'silicon', most = worth(PLAIN_LOT, 1);
  for (const [kind, level] of Object.entries(specials) as [SpecialKind, number][]) {
    const wafers = SPECIAL_LOT[kind][level];
    // A whole FOUP of the same kind that is already there halves it, for some variety.
    const value = worth(wafers, does[kind]) / (1 + loaded[kind] / wafers);
    if (value > most) {
      best = kind;
      most = value;
    }
  }
  return best;
}
