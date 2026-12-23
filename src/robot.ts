import * as THREE from 'three';
import { AMBER, BLUE, COPPER, DARK, figure, GREY, Kit, LIGHT, type Span, STEEL, WHITE } from './toon';
import { inOut, lerp, tween } from './tween';
import type { Wafer } from './wafer';

const LINK = 1.5;
/** Distance from the wrist axis to the centre of a held wafer. */
export const HAND = 1.5;
export const HOME_R = 0.3;
export const HOME_Z = 2.35;
/** Height of the upper arm above the lower one. */
export const ARM_GAP = 0.45;

/** Rounded bar from the origin to -Z. */
function bar(len: number, w0: number, w1: number, [y0, y1]: Span) {
  const s = new THREE.Shape(), cut = 0.025;
  s.absarc(0, 0, w0, Math.PI, 0, false);
  s.absarc(0, len, w1, 0, Math.PI, false);
  return new THREE.ExtrudeGeometry(s, { depth: y1 - y0 - 2 * cut, bevelEnabled: true, bevelSize: 0.02, bevelThickness: cut, bevelSegments: 1, curveSegments: 9 })
    .rotateX(-Math.PI / 2).translate(0, y0 + cut, 0);
}
/** Lies on top of something. */
const flat = (w: number, y: number, [z0, z1]: Span) => new THREE.PlaneGeometry(w, z1 - z0).rotateX(-Math.PI / 2).translate(0, y, (z0 + z1) / 2);

/* ---------- Models, one for each part that moves ---------- */

const CREAM = 0xf5f1e6;
const base = new Kit()
  .lathe([[1, 0], [1, 0.1], [0.92, 0.17], [0, 0.17]], DARK)
  .lathe([[0.76, 0.17], [0.76, 0.42], [0.68, 0.54], [0.63, 1.12], [0.55, 1.24], [0.4, 1.24]], WHITE)
  .lathe([[0.775, 0.24], [0.775, 0.34]], GREY, { ink: false })
  .lathe([[0.655, 0.99], [0.648, 1.09]], AMBER, { glow: 1, ink: false })
  .lathe([[0.47, 1.22], [0.47, 1.29], [0.37, 1.29]], DARK, { ink: false });
for (let i = 0; i < 8; i++) {
  const a = ((i + 0.5) * Math.PI) / 4;
  base.drum(0.06, [0.17, 0.21], Math.sin(a) * 0.86, Math.cos(a) * 0.86, LIGHT, { ink: false }, 6);
}
// Name plate toward the player: Z, T, T.
base.box([-0.42, 0.42], [0.5, 0.92], [0.5, 0.74], DARK, { bevel: 0.03 });
const letter = (w: number, h: number, x: number, y: number, lean = 0) => base.add(new THREE.PlaneGeometry(w, h).rotateZ(lean).translate(x, y, 0.745), AMBER, { glow: 1 });
for (const y of [0.6, 0.82]) letter(0.2, 0.045, -0.25, y);
letter(0.24, 0.045, -0.25, 0.71, 0.85);
for (const x of [0, 0.25]) letter(0.2, 0.045, x, 0.82), letter(0.05, 0.24, x, 0.72);
const baseModel = base.build();

/** Bellows around the lift: folded like an accordion. */
const lift = new Kit()
  .lathe(Array.from({ length: 19 }, (_, i): [number, number] => [i % 2 ? 0.4 : 0.32, -1.65 + i * 0.085]), STEEL)
  .lathe([[0.36, -0.13], [0.52, -0.11], [0.52, -0.03], [0, -0.03]], DARK).build();
const post = new Kit(true).drum(0.27, [0.1, ARM_GAP], 0, 0, STEEL, {}, 14).build();

/** The link at the shoulder: a cap over the joint and a sunk panel. */
const upper = new Kit(true).add(bar(LINK, 0.34, 0.26, [-0.02, 0.12]), WHITE, { ink: true })
  .drum(0.21, [0.12, 0.137], 0, 0, DARK, { ink: false }, 14).drum(0.09, [0.137, 0.142], 0, 0, AMBER, { ink: false, glow: 1 }, 10)
  .add(flat(0.26, 0.124, [-1.15, -0.38]), GREY).add(flat(0.2, 0.127, [-1.12, -0.41]), LIGHT).build();
/** The link from the elbow to the wrist. */
const lower = new Kit(true).add(bar(LINK, 0.25, 0.19, [-0.015, 0.1]), WHITE, { ink: true })
  .drum(0.15, [0.1, 0.12], 0, 0, AMBER, { glow: 1, ink: false }, 14).drum(0.07, [0.12, 0.125], 0, 0, DARK, { ink: false }, 8)
  .add(flat(0.07, 0.104, [-1.2, -0.3]), BLUE).build();
/** Wrist, palm and a fork with a soft pad at each place where the wafer rests. */
const forks = new Kit(true).drum(0.19, [-0.02, 0.07], 0, 0, DARK, {}, 14)
  .box([-0.29, 0.29], [0.012, 0.07], [-0.62, -0.13], DARK, { bevel: 0.015 }).add(flat(0.4, 0.072, [-0.5, -0.43]), AMBER, { glow: 1 });
for (const s of [-1, 1]) {
  forks.box([s * 0.2 - 0.065, s * 0.2 + 0.065], [0.034, 0.064], [-2, -0.55], CREAM);
  for (const z of [-0.9, -1.92]) forks.drum(0.045, [0.064, 0.072], s * 0.2, z, COPPER, { ink: false }, 8);
}
const hand = forks.build();

/** r0 and r1 are the radial extensions of the lower and the upper arm. */
export type Pose = { z: number; theta: number; r0: number; r1: number };

/** One SCARA-style arm. The second one folds to the other side, so that both can be home at once. */
class Arm {
  readonly root = new THREE.Group();
  /** Wafers are parented here; origin is the wafer centre on the blade. */
  readonly grip = new THREE.Group();
  wafer: Wafer | null = null;
  private fore = new THREE.Group();
  private hand = new THREE.Group();

  constructor(private side: 1 | -1) {
    this.root.add(figure(upper), this.fore);
    this.fore.position.set(0, 0.14, -LINK);
    this.fore.add(figure(lower), this.hand);
    this.hand.position.set(0, 0.12, -LINK);
    this.hand.add(figure(hand));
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
  private post = figure(post);

  constructor() {
    this.root.add(figure(baseModel), this.turret);
    this.arms[1].root.position.y = ARM_GAP;
    this.turret.add(figure(lift), this.arms[0].root, this.post, this.arms[1].root);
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
