import type { Vector3 } from 'three';

const DEG = Math.PI / 180;
const GRAVITY = 14, LIFT = 0.0017, MAX_LIFT = 9, DRAG = 0.13;

/** Launch pitch in degrees: the lowest, and what a full-length swipe adds. */
type Pitch = readonly [number, number];
/** Olympics: swipe length sets the height. */
export const LOFTED: Pitch = [2, 7];
/** Zombie attack: peaks below head height, so only aim and range can make a throw miss. */
export const FLAT: Pitch = [0.5, 3];

/** power and loft are 0..1; yaw is the heading in radians (0 = straight down the corridor, positive = right). */
export function launch(v: Vector3, power: number, loft: number, yaw: number, [low, extra]: Pitch) {
  const speed = 24 + 52 * power;
  const pitch = (low + extra * loft) * DEG;
  v.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(speed);
}

/** A spinning disc glides: lift grows with speed squared, so slow throws drop early. */
export function stepFlight(p: Vector3, v: Vector3, dt: number) {
  const lift = Math.min(MAX_LIFT, LIFT * (v.x * v.x + v.z * v.z));
  v.y += (lift - GRAVITY) * dt;
  v.multiplyScalar(1 - DRAG * dt);
  p.addScaledVector(v, dt);
}
