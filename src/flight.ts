import type { Vector3 } from 'three';

const DEG = Math.PI / 180;
const GRAVITY = 14, LIFT = 0.0017, MAX_LIFT = 9, DRAG = 0.13;

/** power and loft are 0..1; aim is the swipe angle in radians (0 = straight up). */
export function launch(v: Vector3, power: number, loft: number, aim: number) {
  const speed = 24 + 52 * power;
  const pitch = (2 + 7 * loft) * DEG;
  const yaw = aim * 0.12;
  v.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(speed);
}

/** A spinning disc glides: lift grows with speed squared, so slow throws drop early. */
export function stepFlight(p: Vector3, v: Vector3, dt: number) {
  const lift = Math.min(MAX_LIFT, LIFT * (v.x * v.x + v.z * v.z));
  v.y += (lift - GRAVITY) * dt;
  v.multiplyScalar(1 - DRAG * dt);
  p.addScaledVector(v, dt);
}
