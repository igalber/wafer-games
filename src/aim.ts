import * as THREE from 'three';
import type { Cell } from './cell';
import { H, HANG_Y, RAIL_Y } from './foup';
import { HAND, HOME_R, HOME_Z } from './robot';
import { type CameraId, settings } from './settings';
import { $ } from './dom';
import { camera, castFrom } from './stage';
import { ANGLES, type Station } from './station';
import { seeThrough } from './toon';
import { WAFER_R } from './wafer';

/* Aiming and tapping from behind the robot, as in Zombie attack and Practice. */

/** Behind the robot and just under the hoist rails. On an upright screen, high up instead: see `fill`. */
export function frame(eye: THREE.Vector3, look: THREE.Vector3, portrait: boolean, ports: number, top = STATS, bottom = 0) {
  document.body.classList.remove('slim');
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
const cornersOf = (ports: number) => ANGLES.slice(0, ports).flatMap((a) => CORNERS.map((c) => c.clone().applyAxisAngle(UP, a - Math.PI / 2)));
/** How far down the screen these corners reach, in pixels; infinite when some are cut off at the sides. */
function reach(corners: THREE.Vector3[], y: number, z: number, pitch: number, focal: number) {
  const sin = Math.sin(pitch), cos = Math.cos(pitch);
  let lowest = 0;
  for (const c of corners) {
    corner.set(c.x, y - c.y, z - c.z);
    const depth = corner.z * cos + corner.y * sin;
    if (depth <= 1 || (Math.abs(corner.x) / depth) * focal >= innerWidth / 2 - 6) return Infinity;
    lowest = Math.max(lowest, innerHeight / 2 + ((corner.y * cos - corner.z * sin) / depth) * focal);
  }
  return lowest;
}
/** The nearest place at this height from which the ports are in view above `bottom`, with the far end at `top`. */
function nearest(corners: THREE.Vector3[], y: number, top: number, bottom: number, focal: number) {
  for (let z = 4; z < 40; z += 0.1) {
    const pitch = pitchTo(y, z, top, focal), lowest = reach(corners, y, z, pitch, focal);
    if (lowest <= bottom) return { z, pitch, lowest };
  }
  return null;
}
/** Tilts a camera so that the far end is `top` pixels from the top. */
const pitchTo = (y: number, z: number, top: number, focal: number) => Math.atan((y - FAR_Y) / (z - FAR_Z)) + below(top, focal);

/**
 * The ports are as wide as the screen long before the scene is as tall as it, so the camera goes up, over the ceiling
 * if need be (which is only drawn from below), until the ports reach the bottom. At each height it is as near as their width allows.
 */
function fill(eye: THREE.Vector3, look: THREE.Vector3, ports: number, above: number, under: number) {
  const [top, bottom] = span(above, under), focal = focalLength(), corners = cornersOf(ports);
  for (let y = 7.3; y <= 24; y += 0.2) {
    const at = nearest(corners, y, top, bottom, focal);
    if (!at) continue;
    eye.set(0, y, at.z);
    lookDown(eye, look, at.pitch);
    if (at.lowest > bottom - 8) return;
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

/* ---------- Cameras to choose from ---------- */

/** One for an upright screen. `z` is for the ports at the back; without them the camera comes as near as the others allow. `far` is where the far end is, in pixels from the top; `focal` the focal length in screen widths. */
type Pose = { y: number; z: number; far: number; focal: number };
const OVERVIEW: Pose = { y: 13, z: 13, far: 102, focal: 1.29 };
const POSES: Record<Exclude<CameraId, 'auto'>, { pose: Pose; /** While a wafer is aimed. */ held?: Pose }> = {
  overview: { pose: OVERVIEW },
  tactical: { pose: { y: 19, z: 19, far: 102, focal: 1.51 } },
  shoulder: { pose: { y: 7.4, z: 11.5, far: 150, focal: 1.29 } },
  dynamic: { pose: OVERVIEW, held: { y: 6.6, z: 3.2, far: 110, focal: 1.29 } },
};

/** The camera of Zombie attack and Practice: the one chosen in the options, or `frame` on a wide screen. */
export class Rig {
  readonly eye = new THREE.Vector3();
  readonly look = new THREE.Vector3();
  private wantEye = new THREE.Vector3();
  private wantLook = new THREE.Vector3();
  private pose?: Pose;
  private held?: Pose;
  private diving = false;

  /** After a change of the screen, the ports, the buttons or the choice. */
  place(portrait: boolean, ports: number, top = STATS, bottom = 0) {
    frame(this.eye, this.look, portrait, ports, top, bottom);
    this.pose = this.held = undefined;
    if (!portrait || settings.camera === 'auto') return;
    const { pose, held } = POSES[settings.camera];
    document.body.classList.add('slim'); // The numbers take less room.
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(innerHeight / 2 / (pose.focal * innerWidth)));
    camera.updateProjectionMatrix();
    this.diving = false;
    const [far, low] = span(pose.far, bottom);
    const z = ports > 2 ? pose.z : nearest(cornersOf(ports), pose.y, far, low, focalLength())?.z ?? pose.z;
    this.pose = { ...pose, z };
    this.held = held;
    this.aim(this.pose);
    this.eye.copy(this.wantEye);
    this.look.copy(this.wantLook);
    seeThrough(pose.y > RAIL_Y);
  }
  private aim({ y, z, far }: Pose) {
    const [top] = span(far, 0);
    this.wantEye.set(0, y, z);
    lookDown(this.wantEye, this.wantLook, pitchTo(y, z, top, focalLength()));
  }
  /** Dives in once the arms are full or no FOUP is open, and stays there until the last wafer is gone. */
  follow(dt: number, cell: Cell) {
    if (!this.pose || !this.held) return;
    const { robot } = cell;
    this.diving = robot.loaded >= 0 && (this.diving || (cell.ready && (robot.free < 0 || !cell.has('open'))));
    this.aim(this.diving ? this.held : this.pose);
    const k = 1 - Math.exp(-9 * dt);
    this.eye.lerp(this.wantEye, k);
    this.look.lerp(this.wantLook, k);
  }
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

const LINE = 24;
/** Like the line of `makeAimLine`, for a wafer that sets off at `bend` from the straight way to a target at this distance. */
export function makeCurve() {
  const geo = new THREE.PlaneGeometry(1, 1, 1, LINE);
  const line = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x35c9f0, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
  line.visible = line.frustumCulled = false;
  const set = (bend: number, distance: number) => {
    const at = geo.attributes.position;
    for (let i = 0; i <= LINE; i++) {
      const turned = 2 * bend * (i / LINE), radius = bend ? distance / (2 * Math.sin(bend)) : 0;
      const way = bend - turned;
      const x = bend ? radius * (Math.cos(way) - Math.cos(bend)) : 0, z = bend ? -radius * (Math.sin(bend) - Math.sin(way)) : -distance * (i / LINE);
      for (const side of [0, 1]) {
        const off = (side - 0.5) * 0.35;
        at.setXYZ(i * 2 + side, x + Math.cos(way) * off, 0.05, z + Math.sin(way) * off);
      }
    }
    at.needsUpdate = true;
  };
  return { line, set };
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
