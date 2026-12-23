import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Bunny suit figure, shared by the fab crew and the zombies. Low enough to walk under the hanging FOUPs. */
export const HEIGHT = 4.95;
export const HIP = 2.35, SHOULDER = 3.72, LEG = 1.12, ARM = 0.82;
export const suitMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });

export function part(geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  geo.scale(sx, sy, sz).translate(x, y, z);
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  geo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  return geo;
}

type Colors = Record<'suit' | 'seam' | 'boot' | 'glove' | 'lens' | 'skin', number>;
/** One geometry per moving part, each hanging from its joint. The extras are merged into the torso and the head. */
export function makeSuit(c: Colors, onTorso: THREE.BufferGeometry[], onHead: THREE.BufferGeometry[]) {
  /** Capsule hanging down from the origin. */
  const limb = (r: number, len: number) => part(new THREE.CapsuleGeometry(r, len, 4, 12), c.suit, 0, -len / 2);
  return {
    torso: mergeGeometries([
      part(new THREE.CapsuleGeometry(0.52, 0.95, 6, 18), c.suit, 0, 3.02, 0, 1.08, 1, 0.78),
      part(new THREE.CylinderGeometry(0.3, 0.6, 0.42, 18), c.suit, 0, 3.98, 0, 1, 1, 0.85),
      part(new THREE.BoxGeometry(0.05, 1.5, 0.03), c.seam, 0, 3.05, 0.405),
      part(new THREE.CylinderGeometry(0.555, 0.555, 0.09, 18), c.seam, 0, 2.62, 0, 1.03, 1, 0.77),
      ...onTorso,
    ]),
    head: mergeGeometries([
      part(new THREE.SphereGeometry(0.41, 20, 16), c.suit, 0, 0.35, 0, 0.92, 1.08, 1),
      part(new THREE.SphereGeometry(0.3, 16, 12), c.skin, 0, 0.36, 0.15, 0.95, 1.05, 1),
      part(new THREE.BoxGeometry(0.5, 0.17, 0.14), c.lens, 0, 0.44, 0.38),
      ...onHead,
    ]),
    upperArm: limb(0.19, ARM),
    foreArm: mergeGeometries([limb(0.165, ARM * 0.8), part(new THREE.SphereGeometry(0.19, 12, 10), c.glove, 0, -ARM, 0, 0.8, 1.2, 0.95)]),
    thigh: limb(0.29, LEG),
    shin: mergeGeometries([limb(0.235, LEG * 0.85), part(new THREE.BoxGeometry(0.4, 0.24, 0.78), c.boot, 0, -LEG + 0.01, 0.14)]),
  };
}
