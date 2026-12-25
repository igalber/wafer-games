import type { Vector3 } from 'three';

const DEG = Math.PI / 180;
const GRAVITY = 14, LIFT = 0.0017, MAX_LIFT = 9, DRAG = 0.13;

/** Launch pitch in degrees: the lowest, and what a full-length swipe adds. */
export type Pitch = readonly [number, number];
/** Olympics: swipe length sets the height. */
export const LOFTED: Pitch = [2, 7];
/** Zombie attack: peaks below head height, so only aim and range can make a throw miss. */
export const FLAT: Pitch = [0.5, 3];

/** power and loft are 0..1; yaw is the heading in radians (0 = straight down the corridor, positive = right). */
export function launch(v: Vector3, power: number, loft: number, yaw: number, [low, extra]: Pitch, boost = 1) {
  const speed = 24 + 52 * power;
  const pitch = (low + extra * loft) * DEG;
  v.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(speed);
  // Only along the floor, so that a boosted throw peaks no higher.
  v.x *= boost;
  v.z *= boost;
}

/** A spinning disc glides: lift grows with speed squared, so slow throws drop early. */
export function stepFlight(p: Vector3, v: Vector3, dt: number) {
  const lift = Math.min(MAX_LIFT, LIFT * (v.x * v.x + v.z * v.z));
  v.y += (lift - GRAVITY) * dt;
  v.multiplyScalar(1 - DRAG * dt);
  p.addScaledVector(v, dt);
}

/** Sets v so that a wafer at p comes down to this height at the target, by default that of the chest, moving at this ground speed. */
export function aimAt(v: Vector3, p: Vector3, target: Vector3, speed: number, height = 3) {
  const dx = target.x - p.x, dz = target.z - p.z, d = Math.max(0.01, Math.hypot(dx, dz)), t = d / speed;
  const fall = GRAVITY - Math.min(MAX_LIFT, LIFT * speed * speed);
  v.set((dx / d) * speed, (height - p.y) / t + (fall * t) / 2, (dz / d) * speed);
}

/* ---------- Curves, for TAIKO wafers ---------- */

/** Smaller bows are a hand that is not quite steady. */
const STEADY = 0.04;
/** The most that a wafer starts off to the side of its target, in radians. */
const MOST_BEND = 0.9;
/**
 * How far to the side of the target a swipe along these points on the screen sends the wafer off, in radians: positive to the right.
 * The swipe is taken for an arc between its ends, so a deeper bow is a wider curve; a straight one gives 0.
 */
export function bendOf(path: readonly { x: number; y: number }[]) {
  const a = path[0], b = path[path.length - 1], dx = b.x - a.x, dy = b.y - a.y, long = Math.hypot(dx, dy);
  if (!long) return 0;
  let bow = 0;
  for (const p of path) {
    const off = ((p.y - a.y) * dx - (p.x - a.x) * dy) / long ** 2;
    if (Math.abs(off) > Math.abs(bow)) bow = off;
  }
  if (Math.abs(bow) < STEADY) return 0;
  return Math.max(-MOST_BEND, Math.min(MOST_BEND, 2 * Math.atan(2 * bow)));
}
/** How far to the side an arc from the middle of the robot may go. The wafer leaves from the end of the arm, already turned to that side, so it gets up to 2.6 units farther out, and must still miss the tools at 10. */
export const ARC_ROOM = 6.5;
/** The same, but no more than keeps an arc from the robot to this target off the tools; `room` is how far to the side the wafer may get. */
export function fitBend(bend: number, target: { x: number; z: number }, room: number) {
  const free = Math.max(0, room - Math.sign(bend) * (target.x / 2));
  const most = 2 * Math.atan((2 * free) / Math.hypot(target.x, target.z));
  return Math.max(-most, Math.min(most, bend));
}
/** Radians to turn right per unit of ground covered, so that a wafer at p moving along v gets to the target on an arc. */
export function curveTo(p: Vector3, v: Vector3, target: { x: number; z: number }) {
  const dx = target.x - p.x, dz = target.z - p.z, d = Math.hypot(dx, dz), speed = Math.hypot(v.x, v.z);
  return d && speed ? (2 * (v.x * dz - v.z * dx)) / (speed * d * d) : 0;
}
/** Turns v to the right by this angle, along the floor. */
export function veer(v: Vector3, angle: number) {
  const cos = Math.cos(angle), sin = Math.sin(angle), { x, z } = v;
  v.x = x * cos - z * sin;
  v.z = x * sin + z * cos;
}
