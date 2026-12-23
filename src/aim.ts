import * as THREE from 'three';
import { HOME_Z } from './robot';
import { camera, castFrom } from './stage';
import type { Station } from './station';

/* Aiming and tapping from behind the robot, as in Zombie attack and Practice. */

/** Behind the robot and just under the hoist rails; far enough back to keep the side ports in view. */
export function frame(eye: THREE.Vector3, look: THREE.Vector3, portrait: boolean) {
  eye.set(0, 7.3, portrait ? 18 : 12.5);
  look.set(0, portrait ? 3.4 : 2.6, -9);
}

export function stationAt(e: PointerEvent, stations: Station[]) {
  const ray = castFrom(e.clientX, e.clientY);
  const ports = stations.filter((s) => s.state !== 'empty');
  const hit = ray.intersectObjects(ports.map((s) => s.foup.hit), false)[0]?.object;
  return ports.find((s) => s.foup.hit === hit);
}
/** Slot of the wafer under the pointer, or -1. */
export function slotAt(e: PointerEvent, { foup }: Station) {
  const hit = castFrom(e.clientX, e.clientY).intersectObjects(foup.slots.filter((s) => s.wafer).map((s) => s.hit), false)[0]?.object;
  return foup.slots.findIndex((s) => s.hit === hit);
}

const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -HOME_Z);
export function groundAt(x: number, y: number) {
  return castFrom(x, y).ray.intersectPlane(plane, new THREE.Vector3());
}
export const MAX_YAW = 1.05;
const base = new THREE.Vector3();
/**
 * Heading for a swipe in pixels. A straight line on the floor is a straight line on screen, so the swipe is laid
 * from the robot's place on screen and read back as a direction on the floor: the wafer goes where the finger points.
 */
export function headingOf(dx: number, dy: number) {
  base.set(0, HOME_Z, 0).project(camera);
  const k = (innerHeight * 0.08) / Math.max(1, Math.hypot(dx, dy));
  const p = groundAt((base.x + 1) * 0.5 * innerWidth + dx * k, (1 - base.y) * 0.5 * innerHeight + dy * k);
  return p ? THREE.MathUtils.clamp(Math.atan2(p.x, -p.z), -MAX_YAW, MAX_YAW) : 0;
}

/** Shows where a swipe will send the wafer. */
export function makeAimLine() {
  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(0.35, 60).rotateX(-Math.PI / 2).translate(0, 0.05, -33),
    new THREE.MeshBasicMaterial({ color: 0xffc247, transparent: true, opacity: 0.45, depthWrite: false }),
  );
  line.visible = false;
  return line;
}
