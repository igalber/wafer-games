import * as THREE from 'three';
import { inOut, lerp, tween } from './tween';
import type { Wafer } from './wafer';

const LINK = 1.5;
/** Distance from the wrist axis to the centre of a held wafer. */
export const HAND = 1.5;
export const HOME_R = 0.3;
export const HOME_Z = 2.35;

const white = new THREE.MeshStandardMaterial({ color: 0xe9edf0, roughness: 0.35, metalness: 0.1 });
const dark = new THREE.MeshStandardMaterial({ color: 0x2b333b, roughness: 0.45, metalness: 0.5 });
const steel = new THREE.MeshStandardMaterial({ color: 0xc3ccd4, roughness: 0.22, metalness: 1 });
const ceramic = new THREE.MeshStandardMaterial({ color: 0xf5f1e6, roughness: 0.5 });
const amber = new THREE.MeshBasicMaterial({ color: 0xffb629 });

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, y = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.y = y;
  m.castShadow = m.receiveShadow = true;
  return m;
}
/** Rounded bar from the origin to -Z. */
function bar(len: number, w0: number, w1: number, h: number, mat: THREE.Material) {
  const s = new THREE.Shape();
  s.absarc(0, 0, w0, Math.PI, 0, false);
  s.absarc(0, len, w1, 0, Math.PI, false);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 20 });
  g.rotateX(-Math.PI / 2);
  return mesh(g, mat);
}

/** r0 and r1 are the radial extensions of the lower and the upper arm. */
export type Pose = { z: number; theta: number; r0: number; r1: number };
/** Height of the upper arm above the lower one. */
export const ARM_GAP = 0.45;

/** One SCARA-style arm. The second one folds to the other side, so that both can be home at once. */
class Arm {
  readonly root = new THREE.Group();
  /** Wafers are parented here; origin is the wafer centre on the blade. */
  readonly grip = new THREE.Group();
  wafer: Wafer | null = null;
  private fore = new THREE.Group();
  private hand = new THREE.Group();

  constructor(private side: 1 | -1) {
    this.root.add(bar(LINK, 0.32, 0.24, 0.1, white));
    this.fore.position.set(0, 0.14, -LINK);
    this.fore.add(bar(LINK, 0.23, 0.17, 0.08, white), mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.02, 24), amber, 0.11));
    this.root.add(this.fore);
    this.hand.position.set(0, 0.12, -LINK);
    this.fore.add(this.hand);

    this.hand.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 32), dark, 0.03));
    const palm = mesh(new THREE.BoxGeometry(0.52, 0.05, 0.45), dark, 0.05);
    palm.position.z = -0.35;
    this.hand.add(palm);
    for (const x of [-0.2, 0.2]) {
      const finger = mesh(new THREE.BoxGeometry(0.11, 0.028, 1.5), ceramic);
      finger.position.set(x, 0.05, -1.25);
      this.hand.add(finger);
    }
    this.grip.position.set(0, 0.075, -HAND);
    this.hand.add(this.grip);
  }
  extend(r: number) {
    // Equal links: the hand always points along the radial direction.
    const a = this.side * Math.acos(THREE.MathUtils.clamp(r / (2 * LINK), -1, 1));
    this.root.rotation.y = a;
    this.fore.rotation.y = -2 * a;
    this.hand.rotation.y = a;
  }
}

/** Z / theta / radial-extension wafer handler. `z` is the height of the lower blade's surface. */
export class Robot {
  readonly root = new THREE.Group();
  readonly pose: Pose = { z: HOME_Z, theta: 0, r0: HOME_R, r1: HOME_R };
  /** Speed factor for every move. */
  pace = 1;
  readonly arms = [new Arm(1), new Arm(-1)];
  private turret = new THREE.Group();
  private post = mesh(new THREE.CylinderGeometry(0.3, 0.3, ARM_GAP, 32), steel, ARM_GAP / 2);

  constructor() {
    this.root.add(mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.16, 48), dark, 0.08));
    this.root.add(mesh(new THREE.CylinderGeometry(0.62, 0.68, 1.1, 48), white, 0.7));
    this.root.add(mesh(new THREE.CylinderGeometry(0.635, 0.635, 0.05, 48), amber, 1.1));
    this.root.add(this.turret);
    this.turret.add(mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.6, 40), steel, -0.85));
    this.turret.add(mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.1, 40), dark, -0.05));
    this.arms[1].root.position.y = ARM_GAP;
    this.turret.add(this.arms[0].root, this.post, this.arms[1].root);
    this.reset();
  }
  get dual() { return this.arms[1].root.visible; }
  set dual(on: boolean) { this.arms[1].root.visible = this.post.visible = on; }
  /** Index of the arm to pick with, or -1. The upper arm comes first, as it is the one that tosses. */
  get free() { return this.arms.findLastIndex((a, i) => !a.wafer && (i === 0 || this.dual)); }
  /** Index of the arm to toss with, or -1: the lower one is a reserve, used only while the upper one is empty. */
  get loaded() { return this.arms.findLastIndex((a) => a.wafer); }

  reset() {
    for (const a of this.arms) {
      a.wafer?.removeFromParent();
      a.wafer = null;
    }
    this.dual = false;
    Object.assign(this.pose, { z: HOME_Z, theta: 0, r0: HOME_R, r1: HOME_R });
    this.apply();
  }
  private apply() {
    this.turret.position.y = this.pose.z - 0.335;
    this.turret.rotation.y = this.pose.theta;
    this.arms[0].extend(this.pose.r0);
    this.arms[1].extend(this.pose.r1);
  }
  /** Only the given axes are driven, so moves on different axes can overlap. */
  move(to: Partial<Pose>, dur: number, ease = inOut) {
    const from = { ...this.pose };
    return tween(dur / this.pace, (k) => {
      for (const axis of Object.keys(to) as (keyof Pose)[]) this.pose[axis] = lerp(from[axis], to[axis]!, k);
      this.apply();
    }, ease);
  }
}
