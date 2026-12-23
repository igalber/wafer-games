import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FOLD, GLOW, SKIN, SUIT } from './figure';

/** Bunny suit figure, shared by the fab crew and the zombies. Low enough to walk under the hanging FOUPs. */
export const HEIGHT = 4.95;
/** Pupils, and whatever is open or empty. */
export const BLACK = 0x120d10;
export const HIP = 2.35, SHOULDER = 3.72, LEG = 1.12, ARM = 0.82;

export function part(geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  geo.scale(sx, sy, sz).translate(x, y, z);
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  geo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  return geo;
}
/** Up to 96 figures are drawn, each several times over, so the small parts are kept coarse. */
export const ball = (r: number) => (r > 0.3 ? new THREE.SphereGeometry(r, 14, 9) : new THREE.SphereGeometry(r, 10, 7));
export const bead = (r: number) => new THREE.SphereGeometry(r, 6, 4);
export const pill = (r: number, h: number) => new THREE.CapsuleGeometry(r, h, 1, 6);
/** An eyeball with an iris that takes the glow of the figure. */
export function eye(x: number, y: number, z: number, r: number, lookX: number, lookY: number) {
  const to = new THREE.Vector3(lookX, lookY, 1).normalize();
  const on = (g: THREE.BufferGeometry, color: number, d: number) => part(g, color, x + to.x * r * d, y + to.y * r * d, z + to.z * r * d);
  return [on(ball(r), 0xfffbe8, 0), on(ball(r * 0.55), GLOW, 0.55), on(ball(r * 0.375), BLACK, 0.76)];
}

/** Hood with a seam over the top and a rim around the face. */
export const hood = (seam: number) => [
  part(ball(0.44), SUIT, 0, 0.37, -0.06, 1.02, 1.08, 1),
  part(new THREE.TorusGeometry(0.365, 0.055, 5, 18), FOLD, 0, 0.35, 0.14, 1, 1.12, 1),
  part(new THREE.TorusGeometry(0.447, 0.016, 3, 12, Math.PI).rotateY(Math.PI / 2), seam, 0, 0.38, -0.06, 1, 1.08, 1),
  part(ball(0.36), SKIN, 0, 0.36, 0.13, 1, 1.05, 0.92),
];
/** Point that a part of the body turns around. */
export function joint(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}
/** Shortest way to turn between two angles. */
export const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** One geometry per moving part, each hanging from its joint. The extras are merged into the torso. */
export function makeSuit(c: Record<'seam' | 'boot' | 'sole', number>, onTorso: THREE.BufferGeometry[]) {
  /** Capsule hanging down from the origin. */
  const limb = (r: number, len: number) => part(new THREE.CapsuleGeometry(r, len, 4, 12), SUIT, 0, -len / 2);
  return {
    torso: mergeGeometries([
      part(new THREE.CapsuleGeometry(0.52, 0.95, 6, 18), SUIT, 0, 3.02, 0, 1.08, 1, 0.78),
      part(new THREE.CylinderGeometry(0.3, 0.6, 0.42, 18), SUIT, 0, 3.98, 0, 1, 1, 0.85),
      part(new THREE.BoxGeometry(0.05, 1.5, 0.03), c.seam, 0, 3.05, 0.405),
      part(new THREE.CylinderGeometry(0.555, 0.555, 0.09, 18), c.seam, 0, 2.62, 0, 1.03, 1, 0.77),
      // Skirt of the hood over the shoulders.
      part(new THREE.CylinderGeometry(0.4, 0.76, 0.42, 14, 1, true), SUIT, 0, 3.86, 0, 1, 1, 0.78),
      part(new THREE.TorusGeometry(0.75, 0.045, 4, 16).rotateX(Math.PI / 2), FOLD, 0, 3.66, 0, 1, 1, 0.78),
      ...onTorso,
    ]),
    upperArm: limb(0.19, ARM),
    thigh: mergeGeometries([limb(0.29, LEG), part(ball(0.2), FOLD, 0, -LEG + 0.06, 0.2, 1, 1.1, 0.6)]),
    shin: mergeGeometries([
      part(new THREE.CapsuleGeometry(0.235, LEG * 0.5, 2, 10), SUIT, 0, -0.32),
      part(new THREE.CylinderGeometry(0.29, 0.25, 0.42, 11), c.boot, 0, -LEG + 0.38, 0), part(new THREE.TorusGeometry(0.28, 0.045, 4, 11).rotateX(Math.PI / 2), c.seam, 0, -LEG + 0.58, 0),
      part(ball(0.36), c.boot, 0, -LEG + 0.14, 0.18, 0.85, 0.7, 1.3), part(ball(0.37), c.sole, 0, -LEG - 0.02, 0.18, 0.88, 0.28, 1.32),
    ]),
  };
}
