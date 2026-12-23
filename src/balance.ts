import { UNITS_PER_M } from './fab';

/* All progression and difficulty tuning for Zombie attack. */

export type ZombieKind = 'walker' | 'runner' | 'brute';
/** ram: GB earned for dropping one. */
export const KINDS: Record<ZombieKind, { hp: number; pace: number; score: number; ram: number }> = {
  walker: { hp: 1, pace: 1, score: 1, ram: 1 },
  runner: { hp: 1, pace: 1.7, score: 1.5, ram: 2 },
  brute: { hp: 3, pace: 0.75, score: 3, ram: 4 },
};
/** Zombies in a wave, seconds between them, walking speed in units per second, and the share of the tougher kinds. */
export const wavePlan = (n: number) => ({
  count: 3 + 2 * n + Math.floor(n * n * 0.45),
  interval: Math.max(0.15, 4.5 * 0.83 ** (n - 1)),
  speed: 2.5 + 0.28 * (n - 1),
  runners: n < 4 ? 0 : Math.min(0.35, 0.08 + 0.03 * (n - 4)),
  brutes: n < 6 ? 0 : Math.min(0.35, 0.06 + 0.025 * (n - 6)),
});
/** GB of RAM for clearing a wave. */
export const waveBonus = (n: number) => 4 * n;
/** Score for a zombie dropped at this distance (world units): 10, plus 1 per metre. */
export const reward = (distance: number) => 10 + Math.round(distance / UNITS_PER_M);

/* ---------- Upgrade tree ---------- */

export type UpgradeId =
  | 'port' | 'hoist' | 'auto'
  | 'servo' | 'toss' | 'arm' | 'align'
  | 'explosive' | 'ricochet' | 'sic' | 'cryo'
  | 'laser' | 'xray' | 'litho';
/** One price in GB, and one line of text, per level. */
export type Upgrade = { id: UpgradeId; name: string; about: string; levels: { price: number; gives: string }[] };
const up = (id: UpgradeId, name: string, about: string, ...levels: [number, string][]): Upgrade =>
  ({ id, name, about, levels: levels.map(([price, gives]) => ({ price, gives })) });
/** Each branch is bought from the top down: one level of an upgrade opens the next one. */
export const TREE: { name: string; nodes: Upgrade[] }[] = [
  { name: 'Load ports', nodes: [
    up('port', 'Extra port', 'Prepare one FOUP while you empty another.', [32, '2 load ports'], [128, '3 load ports'], [384, '4 load ports']),
    up('hoist', 'Fast hoist', 'FOUPs are swapped, docked and opened faster.', [32, '30% faster'], [96, '60% faster'], [256, '100% faster']),
    up('auto', 'Auto load', 'Saves you the taps on a new FOUP.', [64, 'FOUPs dock themselves'], [256, 'FOUPs also open themselves']),
  ] },
  { name: 'Robot', nodes: [
    up('servo', 'Arm speed', 'The robot picks and turns faster.', [16, '20% faster'], [48, '40% faster'], [128, '65% faster'], [384, '100% faster']),
    up('toss', 'Toss speed', 'Wafers fly faster and farther for the same swipe.', [24, '15% faster'], [64, '30% faster'], [192, '45% faster']),
    up('arm', 'Second arm', 'Picks two wafers per trip.', [128, 'Two wafers at a time']),
    up('align', 'Aligner', 'Corrects your aim toward the nearest zombie in line.', [64, 'Stronger aim correction'], [192, 'Strongest aim correction']),
  ] },
  { name: 'Wafers', nodes: [
    up('explosive', 'Explosive', 'Explodes on impact and hits everyone around.', [48, '1 in every lot'], [160, '2 in every lot'], [448, '3 in every lot']),
    up('ricochet', 'Ricochet', 'Bounces on to two more zombies nearby.', [64, '1 in every lot'], [192, '2 in every lot']),
    up('sic', 'Silicon carbide', 'Too hard to break: cuts through everyone in its path.', [128, '1 in every lot'], [320, '2 in every lot']),
    up('cryo', 'Cryo', 'Bursts into cold and slows everyone around for 8 seconds.', [128, '1 in every lot']),
  ] },
  { name: 'Weapons', nodes: [
    up('laser', 'Laser beam', 'Burns down one zombie after another. Drag to steer it.', [96, '1.2 s burst, 20 s reload'], [192, '1.8 s burst, 17 s reload'], [384, '2.4 s burst, 14 s reload']),
    up('xray', 'X-ray beam', 'One flash through everyone in a wide cone.', [256, '40 s reload'], [320, 'Wider, 32 s reload'], [512, 'Widest, 24 s reload']),
    up('litho', 'Litho scanner', 'Steps from zombie to zombie, nearest first, and exposes each in turn.', [512, '6 exposures, 35 s reload'], [640, '9 exposures, 32 s reload'], [1024, '12 exposures, 28 s reload']),
  ] },
];

/* What the levels do. Index 0 is without the upgrade. */
export const HOIST_PACE = [1, 1.3, 1.6, 2];
export const SERVO_PACE = [1, 1.2, 1.4, 1.65, 2];
export const TOSS_BOOST = [1, 1.15, 1.3, 1.45];
/** Largest correction to a throw, in radians. */
export const ASSIST = [0.07, 0.12, 0.18];
export const LASER = { burst: [0, 1.2, 1.8, 2.4], reload: [0, 20, 17, 14], dwell: 0.14, range: 90 };
export const XRAY = { burst: 0.35, reload: [0, 40, 32, 24], halfAngle: [0, 0.24, 0.29, 0.34], range: 80 };
export const LITHO = { shots: [0, 6, 9, 12], reload: [0, 35, 32, 28], step: 0.1, scan: 0.17, range: 90 };
export const BLAST_R = 9;
export const CHILL = { radius: 11, time: 8, pace: 0.25 };
export const RICOCHET = { bounces: 2, range: 26, speed: 46 };
