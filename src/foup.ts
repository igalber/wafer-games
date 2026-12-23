import * as THREE from 'three';
import { lerp, tween } from './tween';
import { Wafer, WAFER_R } from './wafer';

/** Wafer centre when docked, relative to the robot axis. */
export const DOCK_X = -3.9;
export const PORT_Y = 1.6;
export const PARK_X = DOCK_X - 0.45;
export const RAIL_Y = 8.2;
export const HANG_Y = 5.1;
export const W = 1.8, H = 1.72, D = 1.9;
const SLOT0 = 0.24, PITCH = 0.165;
export const FOUP_COLORS = [0xffa726, 0x4fc3f7, 0x9ccc65, 0xf06292, 0xb39ddb];

const dark = new THREE.MeshStandardMaterial({ color: 0x2b333b, roughness: 0.5, metalness: 0.4 });
const white = new THREE.MeshStandardMaterial({ color: 0xdfe5ea, roughness: 0.45, metalness: 0.15 });

function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

export class Foup {
  readonly root = new THREE.Group();
  readonly hit: THREE.Mesh;
  readonly slots: { wafer: Wafer | null; hit: THREE.Mesh; y: number }[] = [];
  readonly door = new THREE.Group();

  /** wafers go in from the bottom slot up; pace speeds up every movement. */
  constructor(wafers: Wafer[], color: number, private pace: number) {
    const shell = new THREE.MeshPhysicalMaterial({
      color, transparent: true, opacity: 0.3, roughness: 0.12, side: THREE.DoubleSide, depthWrite: false,
    });
    const solid = new THREE.MeshStandardMaterial({ color, roughness: 0.4 });
    const panel = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = box(w, h, d, shell, x, y, z);
      m.castShadow = false;
      this.root.add(m);
    };
    panel(0.04, H, W, -D / 2, H / 2, 0);
    panel(D, H, 0.04, 0, H / 2, -W / 2);
    panel(D, H, 0.04, 0, H / 2, W / 2);
    panel(D, 0.04, W, 0, H, 0);
    this.root.add(box(D, 0.08, W, dark, 0, 0.04, 0));
    this.root.add(box(0.5, 0.14, 0.5, solid, 0, H + 0.09, 0), box(0.85, 0.06, 0.85, solid, 0, H + 0.18, 0));
    for (const z of [-1, 1]) {
      this.root.add(box(0.9, 0.1, 0.12, solid, 0, H * 0.55, z * (W / 2 + 0.07)));
      this.root.add(box(0.08, H, 0.07, solid, D / 2, H / 2, (z * W) / 2));
    }
    this.root.add(box(0.08, 0.07, W, solid, D / 2, H, 0));

    this.door.add(box(0.09, H - 0.12, W - 0.1, solid));
    for (const z of [-0.45, 0.45]) this.door.add(box(0.02, 0.3, 0.3, dark, 0.05, 0, z), box(0.03, 0.06, 0.22, white, 0.06, 0, z));
    this.door.position.set(D / 2, H / 2, 0);
    this.root.add(this.door);

    this.hit = box(D + 0.3, H + 0.5, W + 0.4, dark, 0, H / 2 + 0.1, 0);
    this.hit.visible = false;
    this.root.add(this.hit);

    wafers.forEach((wafer, i) => {
      const y = SLOT0 + i * PITCH;
      wafer.position.y = y;
      wafer.rotation.y = Math.random() * 0.3;
      const hit = new THREE.Mesh(new THREE.CylinderGeometry(WAFER_R + 0.12, WAFER_R + 0.12, PITCH, 20));
      hit.position.y = y;
      hit.visible = false;
      for (const z of [-1, 1]) this.root.add(box(1.1, 0.02, 0.14, white, -0.1, y - 0.02, z * 0.81));
      this.root.add(wafer, hit);
      this.slots.push({ wafer, hit, y });
    });
    this.root.position.set(PARK_X, HANG_Y, 0);
  }
  get remaining() { return this.slots.filter((s) => s.wafer).length; }

  async open() {
    const x = this.door.position.x;
    await tween(0.2 / this.pace, (k) => { this.door.position.x = x + 0.32 * k; });
    await tween(0.4 / this.pace, (k) => { this.door.position.y = H / 2 - 1.62 * k; });
  }
  async close() {
    const { x, y } = this.door.position;
    await tween(0.3 / this.pace, (k) => { this.door.position.y = lerp(y, H / 2, k); });
    await tween(0.2 / this.pace, (k) => { this.door.position.x = lerp(x, D / 2, k); });
  }
  dock(inward: boolean) {
    const x = this.root.position.x, to = inward ? DOCK_X : PARK_X;
    return tween(0.35 / this.pace, (k) => { this.root.position.x = lerp(x, to, k); });
  }
  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh && !(o instanceof Wafer)) o.geometry.dispose();
    });
  }
}

const vehicle = white.clone(), claw = dark.clone(), stripe = new THREE.MeshBasicMaterial({ color: 0x5ad1ff });
export const railMat = new THREE.MeshStandardMaterial({ color: 0xb8c3cc, metalness: 0.7, roughness: 0.35 });
/** For a camera above the hoists and their rails, which then hang between it and the corridor. */
export function seeThrough(on: boolean) {
  for (const m of [vehicle, claw, stripe, railMat]) {
    m.transparent = on;
    m.opacity = on ? 0.22 : 1;
    m.depthWrite = !on;
    m.needsUpdate = true;
  }
}

/** Overhead hoist vehicle that delivers FOUPs along the ceiling rail. */
export class Hoist {
  readonly root = new THREE.Group();
  private belts: THREE.Mesh[] = [];
  private gripper = new THREE.Group();

  constructor(private pace: number) {
    this.root.add(box(1.5, 0.7, 2, vehicle, 0, RAIL_Y - 0.55, 0));
    this.root.add(box(1.52, 0.1, 2.02, stripe, 0, RAIL_Y - 0.75, 0));
    for (const z of [-0.35, 0.35]) {
      const b = box(0.05, 1, 0.05, dark, 0, 0, z);
      this.belts.push(b);
      this.root.add(b);
    }
    this.gripper.add(box(1, 0.14, 1, claw));
    this.root.add(this.gripper);
    this.root.position.x = PARK_X;
    this.setGrip(HANG_Y);
  }
  /** y is the base height of the FOUP being carried. */
  private setGrip(y: number) {
    const top = RAIL_Y - 0.9, g = y + H + 0.3;
    this.gripper.position.y = g;
    for (const b of this.belts) {
      b.scale.y = top - g;
      b.position.y = (top + g) / 2;
    }
  }
  /** Travels along the corridor, which runs in the given direction in the load port's own frame. */
  private travel(f: Foup, along: THREE.Vector3, from: number, to: number, dur: number, ease: (k: number) => number) {
    return tween(dur / this.pace, (k) => {
      const d = lerp(from, to, k);
      for (const o of [this.root, f.root]) {
        o.position.x = PARK_X + along.x * d;
        o.position.z = along.z * d;
      }
    }, ease);
  }
  arrive(f: Foup, along: THREE.Vector3) { return this.travel(f, along, 110, 0, 1.3, (k) => 1 - (1 - k) ** 3); }
  leave(f: Foup, along: THREE.Vector3) { return this.travel(f, along, 0, 110, 0.9, (k) => k * k); }
  async lower(f: Foup) {
    await tween(0.8 / this.pace, (k) => {
      f.root.position.y = lerp(HANG_Y, PORT_Y, k);
      this.setGrip(f.root.position.y);
    });
    void tween(0.9 / this.pace, (k) => this.setGrip(lerp(PORT_Y, HANG_Y, k)));
  }
  async raise(f: Foup) {
    await tween(0.4 / this.pace, (k) => this.setGrip(lerp(HANG_Y, PORT_Y, k)));
    await tween(0.6 / this.pace, (k) => {
      f.root.position.y = lerp(PORT_Y, HANG_Y, k);
      this.setGrip(f.root.position.y);
    });
  }
}

export function makeLoadPort() {
  const g = new THREE.Group();
  const face = DOCK_X + D / 2 + 0.03;
  g.add(box(2.7, 0.12, 2, dark, DOCK_X - 0.2, PORT_Y - 0.06, 0));
  g.add(box(0.7, PORT_Y - 0.12, 1.9, white, face - 0.5, (PORT_Y - 0.12) / 2, 0));
  for (const z of [-1.13, 1.13]) g.add(box(0.1, 4, 0.34, white, face, 2, z));
  g.add(box(0.1, 0.5, 2.1, white, face, 3.75, 0));
  [0x59e07a, 0xffb629, 0x5ad1ff].forEach((c, i) => {
    g.add(box(0.03, 0.09, 0.22, new THREE.MeshBasicMaterial({ color: c }), face + 0.06, 3.75, -0.35 + i * 0.35));
  });
  return g;
}
