import { UNITS_PER_M } from './fab';
import type { SpecialKind } from './wafer';

/* Difficulty of Zombie attack, and the upgrades, which count in every mode. */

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
export function kindFor(wave: number): ZombieKind {
  let r = Math.random();
  for (const [kind, from, share, growth, most] of MIX) {
    if (wave >= from && (r -= Math.min(most, share + growth * (wave - from))) < 0) return kind;
  }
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
  | 'explosive' | 'blast' | 'ricochet' | 'sic'
  | 'laser' | 'xray' | 'litho' | 'cryo' | 'killall'
  | 'ionizer' | GuardId;
/** What can be upgraded. Every node of the web adds one level to a track; gives has one line per level. */
export const TRACKS: Record<TrackId, { name: string; about: string; gives: string[] }> = {
  port: { name: 'Load port', about: 'Prepare one FOUP while you empty another.', gives: ['2 load ports', '3 load ports', '4 load ports'] },
  hoist: { name: 'Fast hoist', about: 'FOUPs are swapped, docked and opened faster.', gives: ['30% faster', '60% faster', '100% faster', '140% faster'] },
  auto: { name: 'Auto load', about: 'Saves you the taps on a new FOUP.', gives: ['FOUPs dock themselves', 'FOUPs also open themselves'] },
  servo: { name: 'Arm speed', about: 'The robot picks and turns faster.', gives: ['20% faster', '40% faster', '65% faster', '100% faster', '140% faster'] },
  toss: { name: 'Toss speed', about: 'Wafers fly faster and farther for the same swipe.', gives: ['15% faster', '30% faster', '45% faster', '60% faster'] },
  arm: { name: 'Second arm', about: 'Holds a second wafer in reserve, from any FOUP you like. The top one is always tossed first.', gives: ['Room for a second wafer'] },
  align: { name: 'Aligner', about: 'Corrects your aim toward the nearest target in line. In Olympics it steers past people instead.', gives: ['Stronger aim correction', 'Even stronger aim correction', 'Strongest aim correction'] },
  yield: { name: 'RAM yield', about: 'Zombies and waves are worth more RAM.', gives: ['25% more RAM', '50% more RAM', 'Twice the RAM'] },
  explosive: { name: 'Explosive wafer', about: 'Explodes on impact and hits everyone around. Comes in its own FOUP, and supply is short.', gives: ['3 in a FOUP', '4 in a FOUP', '5 in a FOUP'] },
  blast: { name: 'Bigger blast', about: 'Explosive wafers reach farther.', gives: ['20% wider', '45% wider'] },
  ricochet: { name: 'AlTiC wafer', about: 'Hard ceramic that bounces on to two more zombies nearby. Comes in its own FOUP, and supply is short.', gives: ['4 in a FOUP', '6 in a FOUP'] },
  sic: { name: 'Silicon carbide', about: 'Too hard to break: cuts through everyone in its path. Comes in its own FOUP, and supply is short.', gives: ['3 in a FOUP', '5 in a FOUP'] },
  laser: { name: 'Laser beam', about: 'Point at a zombie: it burns down that one and the two nearest to it.', gives: ['20 s reload', '15 s reload', '11 s reload'] },
  xray: { name: 'X-ray beam', about: 'Aim it down the fab: one flash drops everyone inside the beam.', gives: ['40 s reload', 'Wider, 32 s reload', 'Widest, 24 s reload'] },
  litho: { name: 'Litho scanner', about: 'Exposes every zombie in the fab one after another, nearest first.', gives: ['60 s reload', 'Scans twice as fast, 45 s reload'] },
  cryo: { name: 'Deep chill', about: 'Chills the whole corridor and slows every zombie already in it.', gives: ['Slows for 8 seconds, 45 s reload', 'Slows for 14 seconds, 35 s reload'] },
  killall: { name: 'Kill All', about: 'One button drops every zombie in the fab at once, bosses included. Nothing takes longer to re-arm.', gives: ['180 s reload'] },
  ionizer: { name: 'Ionizer', about: 'Hangs across the corridor, 8 m from the robot. Every zombie that passes under it is slowed for the rest of its way.', gives: ['35% slower, bosses 15%'] },
  curtain: { name: 'Light curtain', about: 'The outermost safety line. Drops the first zombie to cross it, and re-arms with every wave.', gives: ['One zombie per wave'] },
  bar: { name: 'Protective bar', about: 'A barrier behind the light curtain. Strikes down the first zombie to reach it, and re-arms with every wave.', gives: ['One zombie per wave'] },
  mat: { name: 'Safety mat', about: 'The last line, right in front of the robot. Shocks the first zombie to step on it, and re-arms with every wave.', gives: ['One zombie per wave'] },
};

/** Tracks that count in Zombie attack only. The rest belong to the robot and its ports, and count in every mode. */
export const ZOMBIES_ONLY: ReadonlySet<TrackId> = new Set<TrackId>(['yield', 'explosive', 'blast', 'ricochet', 'sic', 'cryo', 'laser', 'xray', 'litho', 'killall', 'ionizer', 'curtain', 'bar', 'mat']);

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
    node('blast1', 64),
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
export const HOIST_PACE = [1, 1.3, 1.6, 2, 2.4];
export const SERVO_PACE = [1, 1.2, 1.4, 1.65, 2, 2.4];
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
export const SPECIAL_LOT: Record<SpecialKind, number[]> = { explosive: [0, 3, 4, 5], ricochet: [0, 4, 6], sic: [0, 3, 5] };
/** How many zombies must drop before the next FOUP of a kind is in stock. A run starts with one of each. */
export const RESTOCK: Record<SpecialKind, number> = { explosive: 20, ricochet: 16, sic: 20 };
/** Most FOUPs of a kind that are kept in stock. */
export const STOCK_MOST = 2;
export const BLAST_R = [9, 10.8, 13];
export const RAM_YIELD = [1, 1.25, 1.5, 2];
/** pace: what is left of their speed. */
export const CHILL = { time: [0, 8, 14], reload: [0, 45, 35], pace: 0.25, bossPace: 0.6 };
export const RICOCHET = { bounces: 2, range: 26, speed: 46 };
