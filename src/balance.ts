import { UNITS_PER_M } from './fab';

/* All economy and difficulty tuning. */

/** Zombies in a wave, seconds between them, and their walking speed in units per second. */
export const wavePlan = (n: number) => ({
  count: 3 + 2 * n,
  interval: Math.max(0.5, 4.5 * 0.86 ** (n - 1)),
  speed: Math.min(5.5, 2.5 + 0.14 * (n - 1)),
});

/** Score and money for a zombie dropped at this distance (world units): 10, plus 1 per metre. */
export const reward = (distance: number) => 10 + Math.round(distance / UNITS_PER_M);

export type UpgradeId = 'port' | 'arm' | 'laser' | 'xray' | 'gold';
/** One price per level. */
export const UPGRADES: { id: UpgradeId; name: string; about: string; prices: number[] }[] = [
  { id: 'port', name: 'Load port', about: 'One more FOUP within reach, so you can prepare a lot while using another.', prices: [120, 280, 450] },
  { id: 'gold', name: 'Golden wafer', about: 'The top wafer of every lot explodes on impact.', prices: [180] },
  { id: 'arm', name: 'Second arm', about: 'Pick two wafers at once and toss them back to back.', prices: [220] },
  { id: 'laser', name: 'Laser', about: 'Short beam that burns down one zombie after another. Long reload.', prices: [320] },
  { id: 'xray', name: 'X-ray', about: 'One flash through everyone in a wide cone. Longer reload.', prices: [480] },
];

export const BLAST_R = 9;
export const LASER = { burst: 1.5, reload: 20, dwell: 0.14, range: 90 };
export const XRAY = { burst: 0.35, reload: 40, halfAngle: 0.24, range: 80 };
