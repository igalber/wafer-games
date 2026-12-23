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

/** Sets v so that a wafer at p comes down to chest height at the target, moving at this ground speed. */
export function aimAt(v: Vector3, p: Vector3, target: Vector3, speed: number) {
  const dx = target.x - p.x, dz = target.z - p.z, d = Math.max(0.01, Math.hypot(dx, dz)), t = d / speed;
  const fall = GRAVITY - Math.min(MAX_LIFT, LIFT * speed * speed);
  v.set((dx / d) * speed, (3 - p.y) / t + (fall * t) / 2, (dz / d) * speed);
}
