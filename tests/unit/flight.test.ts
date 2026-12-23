import { expect, test } from '@playwright/test';
import { Vector3 } from 'three';
import { TOSS_BOOST } from '../../src/balance';
import { aimAt, FLAT, launch, LOFTED, stepFlight } from '../../src/flight';
import { HOME_Z } from '../../src/robot';

const DT = 1 / 240;
/** Throws straight down the corridor from the robot's hand; returns how far and how high the wafer gets. */
function fly(power: number, loft: number, pitch: typeof FLAT, boost = 1) {
  const p = new Vector3(0, HOME_Z, 0), v = new Vector3();
  launch(v, power, loft, 0, pitch, boost);
  let peak = p.y;
  for (let t = 0; p.y > 0 && t < 30; t += DT) {
    stepFlight(p, v, DT);
    peak = Math.max(peak, p.y);
  }
  expect(p.y, 'lands').toBeLessThanOrEqual(0);
  return { distance: -p.z, peak };
}

test('a faster swipe flies farther', () => {
  for (const pitch of [FLAT, LOFTED]) {
    const far = [0, 0.25, 0.5, 0.75, 1].map((power) => fly(power, 0.5, pitch).distance);
    expect(far).toEqual([...far].sort((a, b) => a - b));
    expect(far[4]).toBeGreaterThan(far[0] * 1.5);
  }
});

test('in Zombie attack no throw passes over a head', () => {
  for (const boost of TOSS_BOOST) expect(fly(1, 1, FLAT, boost).peak, `boost ${boost}`).toBeLessThan(4.95);
});

test('positive yaw goes right, and zero goes straight', () => {
  const v = new Vector3();
  launch(v, 0.5, 0.5, 0.3, FLAT);
  expect(v.x).toBeGreaterThan(0);
  expect(v.z).toBeLessThan(0);
  launch(v, 0.5, 0.5, 0, FLAT);
  expect(v.x).toBeCloseTo(0);
});

test('a ricochet comes down on its target at chest height', () => {
  const p = new Vector3(2, 3, -10), target = new Vector3(-6, 0, -28), v = new Vector3();
  aimAt(v, p, target, 46);
  let gap = Infinity, height = 0;
  for (let i = 0; i < 480; i++) {
    stepFlight(p, v, DT);
    const d = Math.hypot(p.x - target.x, p.z - target.z);
    if (d < gap) { gap = d; height = p.y; }
  }
  expect(gap).toBeLessThan(0.5);
  expect(Math.abs(height - 3)).toBeLessThan(1);
});
