import { expect, test } from '@playwright/test';
import { Vector3 } from 'three';
import { MASK, TOSS_BOOST } from '../../src/balance';
import { aimAt, ARC_ROOM, bendOf, curveTo, fitBend, FLAT, launch, LOFTED, stepFlight, veer } from '../../src/flight';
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

test.describe('curves', () => {
  const swipe = (bow: number) => Array.from({ length: 21 }, (_, i) => ({ x: 200 + Math.sin((i / 20) * Math.PI) * bow, y: 600 - i * 20 }));

  test('a bowed swipe bends to its side, a deeper bow bends more, and a shaky straight one does not', () => {
    expect(bendOf(swipe(0))).toBe(0);
    expect(bendOf(swipe(8))).toBe(0);
    expect(bendOf(swipe(60))).toBeGreaterThan(0.3);
    expect(bendOf(swipe(-60))).toBeCloseTo(-bendOf(swipe(60)));
    expect(bendOf(swipe(100))).toBeGreaterThan(bendOf(swipe(60)));
    expect(bendOf([{ x: 1, y: 1 }])).toBe(0);
  });

  test('a curve comes back to its target, and stays off the tools', () => {
    for (const bend of [0.9, -0.9, 0.3]) for (const target of [{ x: 0, z: -20 }, { x: -7, z: -20 }, { x: 0, z: -40 }, { x: 0, z: -50 }, { x: 6, z: -70 }]) {
      const fit = fitBend(bend, target, ARC_ROOM), yaw = Math.atan2(target.x, -target.z) + fit, v = new Vector3();
      // It leaves from the end of the arm.
      const p = new Vector3(Math.sin(yaw) * 4, HOME_Z, -Math.cos(yaw) * 4);
      expect(Math.sign(fit)).toBe(Math.sign(bend));
      launch(v, 1, 0.5, yaw, FLAT);
      const curve = curveTo(p, v, target);
      let miss = Infinity, side = 0; // Up to the target.
      for (let t = 0; t < 4 && p.y > 0 && miss >= 0.6; t += DT) {
        veer(v, curve * Math.hypot(v.x, v.z) * DT);
        stepFlight(p, v, DT);
        miss = Math.min(miss, Math.hypot(p.x - target.x, p.z - target.z));
        side = Math.max(side, Math.abs(p.x));
      }
      expect(miss, `bend ${bend} to ${target.x}, ${target.z}`).toBeLessThan(0.6);
      expect(side).toBeLessThan(9.2);
    }
  });
});

test('a bounce off the floor stays below the heads, and flies on', () => {
  for (const boost of TOSS_BOOST) {
    const p = new Vector3(0, 0.03, 0), v = new Vector3();
    launch(v, 1, 0, 0, FLAT, boost);
    v.multiplyScalar(MASK.keep).setY(MASK.up);
    let peak = 0;
    for (let t = 0; p.y > 0 && t < 9; t += DT) { stepFlight(p, v, DT); peak = Math.max(peak, p.y); }
    expect(peak, `boost ${boost}`).toBeLessThan(4.95);
    expect(-p.z).toBeGreaterThan(20);
  }
});
