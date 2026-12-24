import * as THREE from 'three';
import { H, HANG_Y, RAIL_Y } from './foup';
import { HAND, HOME_R, HOME_Z } from './robot';
import { $, camera, castFrom } from './stage';
import { ANGLES, type Station } from './station';
import { seeThrough } from './toon';
import { WAFER_R } from './wafer';

/* Aiming and tapping from behind the robot, as in Zombie attack and Practice. */

/** Behind the robot and just under the hoist rails. On an upright screen, high up instead: see `fill`. */
export function frame(eye: THREE.Vector3, look: THREE.Vector3, portrait: boolean, ports: number, top = STATS, bottom = 0) {
  if (portrait) {
    fill(eye, look, ports, top, bottom);
    seeThrough(eye.y > RAIL_Y);
    return;
  }
  seeThrough(false);
  eye.set(0, 7.3, 12.5);
  look.set(0, 2.6, -9);
}

/* An upright screen: the far end of the corridor goes right under the numbers, and the ports down to the hint. */

/** Pixels taken at the top by the numbers, and at the bottom by a hint of two lines, without the safe areas of the phone. */
const STATS = 66, HINT = 94;
/** Pixels between the numbers and the hint, from the top of the screen. */
function span(top: number, bottom: number) {
  const { paddingTop, paddingBottom } = getComputedStyle($('hud')); // The safe areas.
  return [Math.max(16, parseFloat(paddingTop)) - 16 + top, innerHeight - Math.max(24, parseFloat(paddingBottom)) + 24 - HINT - bottom];
}
/** The middle of the screen looks this far below the line of sight that is `y` pixels from the top. */
const below = (y: number, focal: number) => Math.atan((innerHeight / 2 - y) / focal);
const focalLength = () => innerHeight / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
const lookDown = (eye: THREE.Vector3, look: THREE.Vector3, pitch: number) => look.set(0, eye.y - Math.sin(pitch) * 10, eye.z - Math.cos(pitch) * 10);
/** The heads of those who have just come in at the far end. */
const FAR_Z = -105, FAR_Y = 5;
/** Corners of a load port with its FOUP, docked or hanging, in the frame of its station. */
const CORNERS = [[-5.5, 0.8, 1], [-5.3, HANG_Y + H, 0.9]].flatMap(([x, y, z]) => [new THREE.Vector3(x, y, z), new THREE.Vector3(x, y, -z)]);
const corner = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

/**
 * The ports are as wide as the screen long before the scene is as tall as it, so the camera goes up, over the ceiling
 * if need be (which is only drawn from below), until the ports reach the bottom. At each height it is as near as their width allows.
 */
function fill(eye: THREE.Vector3, look: THREE.Vector3, ports: number, above: number, under: number) {
  const [top, bottom] = span(above, under), focal = focalLength();
  const corners = ANGLES.slice(0, ports).flatMap((a) => CORNERS.map((c) => c.clone().applyAxisAngle(UP, a - Math.PI / 2)));
  for (let y = 7.3; y <= 24; y += 0.2) {
    let lowest = 0;
    for (let z = 4; z < 40; z += 0.1) {
      const pitch = Math.atan((y - FAR_Y) / (z - FAR_Z)) + below(top, focal);
      const sin = Math.sin(pitch), cos = Math.cos(pitch);
      lowest = 0;
      const fits = corners.every((c) => {
        corner.set(c.x, y - c.y, z - c.z);
        const depth = corner.z * cos + corner.y * sin;
        const down = innerHeight / 2 + ((corner.y * cos - corner.z * sin) / depth) * focal;
        lowest = Math.max(lowest, down);
        return depth > 1 && down <= bottom && (Math.abs(corner.x) / depth) * focal < innerWidth / 2 - 6;
      });
      if (!fits) continue;
      eye.set(0, y, z);
      lookDown(eye, look, pitch);
      break;
    }
    if (lowest > bottom - 8) return;
  }
}

/** Close behind a wafer held at this height, on an upright screen: the wafer right over the hint, and the far end under the numbers. */
export function frameHeld(eye: THREE.Vector3, look: THREE.Vector3, height: number) {
  const [top, bottom] = span(STATS, 0), focal = focalLength();
  const pitch = below(top, focal);
  const z = 2.6, edge = WAFER_R - HOME_R - HAND; // The near edge of the wafer.
  eye.set(0, Math.min(7.9, height + Math.tan(pitch - below(bottom, focal)) * (z - edge)), z);
  lookDown(eye, look, pitch);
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
