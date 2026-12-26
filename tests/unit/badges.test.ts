import { expect, test } from '@playwright/test';
import { Vector3 } from 'three';
import { isBossWave, LASER, wavePlan } from '../../src/balance';
import { AT, BADGES, TAKEN_BACK } from '../../src/badges';
import { launch, LOFTED, stepFlight } from '../../src/flight';
import { CEILING, UNITS_PER_M } from '../../src/fab';
import { HOME_Z } from '../../src/robot';

test('there are 56 achievements with ids and titles of their own', () => {
  expect(BADGES).toHaveLength(56);
  for (const key of ['id', 'title', 'how'] as const) expect(new Set(BADGES.map((b) => b[key])).size, key).toBe(56);
  expect(BADGES.filter((b) => b.group === 'Hidden')).toHaveLength(11);
});

test('the fresh start takes back what was earned in Zombie attack, and nothing else', () => {
  expect(BADGES.map((b) => b.id).filter((id) => !TAKEN_BACK.includes(id))).toEqual(['early', 'cog', 'die-shot', 'zero-defects', 'z-max', 'all-errors', 'flawless', 'retry', 'unknown', 'done', 'standup', 'retro', 'ehs', 'negative-yield', 'no-repro', 'wont-fix', 'oht']);
});

test('the distance asked for in Olympics can be thrown, but not by just any throw', () => {
  /** Metres down the corridor, or 0 when it hits the ceiling. */
  const fly = (power: number, loft: number) => {
    const p = new Vector3(0, HOME_Z, 0), v = new Vector3();
    launch(v, power, loft, 0, LOFTED);
    while (p.y > 0) {
      stepFlight(p, v, 1 / 240);
      if (p.y >= CEILING - 0.1) return 0;
    }
    return -p.z / UNITS_PER_M;
  };
  const best = (power: number) => Math.max(...Array.from({ length: 51 }, (_, i) => fly(power, i / 50)));
  expect(best(1)).toBeGreaterThan(AT.metres + 2);
  expect(best(0.7)).toBeLessThan(AT.metres);
});

test('there are enough zombies for what is asked in one shot', () => {
  const largest = (to: number) => Math.max(...Array.from({ length: to }, (_, i) => i + 1).filter((n) => !isBossWave(n)).map((n) => wavePlan(n).count));
  // Well before the waves where runs with every upgrade end.
  expect(largest(12)).toBeGreaterThan(AT.killAll * 2);
  expect(wavePlan(AT.yieldWave).count).toBeGreaterThan(AT.yieldTosses);
  expect(LASER.targets).toBeGreaterThan(0);
});
