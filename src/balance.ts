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
  /** Liquid nitrogen: slow, and the ice takes a hit. Cold does not slow them further. */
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
/** Zombies in a wave, seconds between them, and walking speed in units per second. A boss brings a smaller crowd. */
export const wavePlan = (n: number) => ({
  count: Math.floor((3 + 2 * n + Math.floor(n * n * 0.45)) * (isBossWave(n) ? 0.4 : 1)),
  interval: Math.max(0.15, 3 * 0.86 ** (n - 1)) * (isBossWave(n) ? 2.5 : 1),
  speed: 4.5 + 0.17 * (n - 1),
});
/** calls: how many zombies it calls in each time it loses a third of its health. */
export const bossPlan = (n: number) => {
  const nth = n / BOSS_EVERY;
  return { name: ['Shift Manager', 'Fab Director', 'The Auditor'][(nth - 1) % 3], hp: Math.round(34 * nth ** 1.4), speed: 3.1 + 0.5 * nth, calls: 3 + 2 * nth, ram: nth };
};
/** GB of RAM for clearing a wave. */
export const waveBonus = (n: number) => 4 + 4 * n;
/** Score for a zombie dropped at this distance (world units): 10, plus 1 per metre. */
export const reward = (distance: number) => 10 + Math.round(distance / UNITS_PER_M);

/* ---------- Upgrade web ---------- */

export type TrackId =
  | 'port' | 'hoist' | 'auto' | 'servo' | 'toss' | 'arm' | 'align' | 'yield'
  | 'explosive' | 'blast' | 'ricochet' | 'sic' | 'cryo'
  | 'laser' | 'xray' | 'litho';
/** What can be upgraded. Every node of the web adds one level to a track; gives has one line per level. */
export const TRACKS: Record<TrackId, { name: string; about: string; gives: string[] }> = {
  port: { name: 'Load port', about: 'Prepare one FOUP while you empty another.', gives: ['2 load ports', '3 load ports', '4 load ports'] },
  hoist: { name: 'Fast hoist', about: 'FOUPs are swapped, docked and opened faster.', gives: ['30% faster', '60% faster', '100% faster'] },
  auto: { name: 'Auto load', about: 'Saves you the taps on a new FOUP.', gives: ['FOUPs dock themselves', 'FOUPs also open themselves'] },
  servo: { name: 'Arm speed', about: 'The robot picks and turns faster.', gives: ['20% faster', '40% faster', '65% faster', '100% faster'] },
  toss: { name: 'Toss speed', about: 'Wafers fly faster and farther for the same swipe.', gives: ['15% faster', '30% faster', '45% faster'] },
  arm: { name: 'Second arm', about: 'Holds a second wafer in reserve, from any FOUP you like. The top one is always tossed first.', gives: ['Room for a second wafer'] },
  align: { name: 'Aligner', about: 'Corrects your aim toward the nearest target in line. In Olympics it steers past people instead.', gives: ['Stronger aim correction', 'Strongest aim correction'] },
  yield: { name: 'RAM yield', about: 'Zombies and waves are worth more RAM.', gives: ['25% more RAM', '50% more RAM', 'Twice the RAM'] },
  explosive: { name: 'Explosive wafer', about: 'Explodes on impact and hits everyone around. Comes in its own FOUP, and supply is short.', gives: ['3 in a FOUP', '4 in a FOUP', '5 in a FOUP'] },
  blast: { name: 'Bigger blast', about: 'Explosive wafers reach farther.', gives: ['20% wider', '45% wider'] },
  ricochet: { name: 'Ricochet wafer', about: 'Bounces on to two more zombies nearby. Comes in its own FOUP, and supply is short.', gives: ['4 in a FOUP', '6 in a FOUP'] },
  sic: { name: 'Silicon carbide', about: 'Too hard to break: cuts through everyone in its path. Comes in its own FOUP, and supply is short.', gives: ['3 in a FOUP', '5 in a FOUP'] },
  cryo: { name: 'Cryo wafer', about: 'Bursts into cold and slows everyone around. Comes in its own FOUP, and supply is short.', gives: ['2 in a FOUP, slows for 8 seconds', '3 in a FOUP, slows for 14 seconds'] },
  laser: { name: 'Laser beam', about: 'Burns down one zombie after another. Drag to steer it.', gives: ['1.2 s burst, 20 s reload', '1.8 s burst, 17 s reload', '2.4 s burst, 14 s reload'] },
  xray: { name: 'X-ray beam', about: 'One flash through everyone in a wide cone.', gives: ['40 s reload', 'Wider, 32 s reload', 'Widest, 24 s reload'] },
  litho: { name: 'Litho scanner', about: 'Steps from zombie to zombie, nearest first, and exposes each in turn.', gives: ['7 exposures, 35 s reload', '12 exposures, 28 s reload'] },
};

/** Tracks that count in Zombie attack only. The rest belong to the robot and its ports, and count in every mode. */
export const ZOMBIES_ONLY: ReadonlySet<TrackId> = new Set<TrackId>(['yield', 'explosive', 'blast', 'ricochet', 'sic', 'cryo', 'laser', 'xray', 'litho']);

/** track and number make the id that is saved, so keep them stable. price is in GB. */
export type WebNode = { id: string; track: TrackId; price: number; next: WebNode[] };
const node = (id: string, price: number, ...next: WebNode[]): WebNode => ({ id, track: id.replace(/\d+$/, '') as TrackId, price, next });
/**
 * The web grows from one node; buying a node reveals the ones after it, always three or none.
 * A special wafer or weapon must come before its own improvements; the plain speed and count tracks can appear anywhere.
 */
export const WEB = node('servo1', 8,
  node('port1', 24,
    node('toss1', 24),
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
      node('litho1', 448, node('laser3', 384), node('litho2', 768), node('xray3', 512)),
      node('align2', 160)),
    node('align1', 64)));

/* What the levels do. Index 0 is without the upgrade. */
export const HOIST_PACE = [1, 1.3, 1.6, 2];
export const SERVO_PACE = [1, 1.2, 1.4, 1.65, 2];
export const TOSS_BOOST = [1, 1.15, 1.3, 1.45];
/** Largest correction to a throw, in radians. */
export const ASSIST = [0.07, 0.12, 0.18];
/** The same for Olympics, where it serves to avoid people, along a corridor that takes far smaller angles. */
export const SWERVE = [0, 0.03, 0.06];
export const LASER = { burst: [0, 1.2, 1.8, 2.4], reload: [0, 20, 17, 14], dwell: 0.14, range: 90 };
export const XRAY = { burst: 0.35, reload: [0, 40, 32, 24], halfAngle: [0, 0.24, 0.29, 0.34], range: 80 };
export const LITHO = { shots: [0, 7, 12], reload: [0, 35, 28], step: 0.1, scan: 0.17, range: 90 };
/** Wafers in a special FOUP. */
export const SPECIAL_LOT: Record<SpecialKind, number[]> = { explosive: [0, 3, 4, 5], ricochet: [0, 4, 6], sic: [0, 3, 5], cryo: [0, 2, 3] };
/** How many zombies must drop before the next FOUP of a kind is in stock. A run starts with one of each. */
export const RESTOCK: Record<SpecialKind, number> = { explosive: 20, ricochet: 16, sic: 20, cryo: 24 };
/** Most FOUPs of a kind that are kept in stock. */
export const STOCK_MOST = 2;
export const BLAST_R = [9, 10.8, 13];
export const RAM_YIELD = [1, 1.25, 1.5, 2];
export const CHILL = { radius: 11, time: [0, 8, 14], pace: 0.25 };
export const RICOCHET = { bounces: 2, range: 26, speed: 46 };
