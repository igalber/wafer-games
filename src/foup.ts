import * as THREE from 'three';
import { AMBER, BLACK, BLUE, DARK, solid, GREEN, GREY, inkOf, Kit, LIGHT, overhead, STEEL, steps, tinted, WHITE, YELLOW } from './toon';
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
/** From one wafer to the next: closer together when there are many. */
const pitchOf = (wafers: number) => Math.min(PITCH, 1.36 / wafers);
export const FOUP_COLORS = [0xffa726, 0x4fc3f7, 0x9ccc65, 0xf06292, 0xb39ddb];

/** Makes something once per key and shares it from then on. */
function once<K, T>(make: (key: K) => T) {
  const made = new Map<K, T>();
  return (key: K) => {
    if (!made.has(key)) made.set(key, make(key));
    return made.get(key)!;
  };
}

/* ---------- Models. All geometry is shared, so none of it may be disposed of ---------- */

/** Everything of a FOUP but its door, its clear walls and the wafers. The coloured parts are marked `accent`. */
export function foupFrame() {
  const k = new Kit(true), x = D / 2 - 0.05, z = W / 2 - 0.04;
  k.box([-D / 2, D / 2], [0, 0.1], [-W / 2, W / 2], DARK);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) k.box([sx * x - 0.05, sx * x + 0.05], [0.1, H], [sz * z - 0.05, sz * z + 0.05], 0xffffff, { accent: true });
    k.box([sx * x - 0.06, sx * x + 0.06], [H - 0.06, H + 0.05], [-W / 2 - 0.02, W / 2 + 0.02], 0xffffff, { accent: true });
  }
  for (const s of [-1, 1]) {
    k.box([-x, x], [H - 0.06, H + 0.04], [s * z - 0.05, s * z + 0.05], 0xffffff, { accent: true, ink: false });
    // Handle, and a label with a bar code.
    const side = s * (W / 2 + 0.07);
    k.box([-0.5, 0.5], [H * 0.55 - 0.07, H * 0.55 + 0.07], [side - 0.08, side + 0.08], 0xffffff, { accent: true });
  }
  k.ends(W / 2 + 0.012, [-0.7, -0.2], [0.2, 0.5], WHITE);
  for (const [i, w] of [0.05, 0.02, 0.06, 0.03, 0.05].entries()) k.ends(W / 2 + 0.018, [-0.64 + i * 0.09, -0.64 + i * 0.09 + w], [0.25, 0.45], BLACK);
  // Flange that the hoist grips.
  k.box([-0.25, 0.25], [H + 0.04, H + 0.15], [-0.25, 0.25], 0xb0b0b0, { accent: true, ink: false });
  return k.box([-0.43, 0.43], [H + 0.14, H + 0.22], [-0.43, 0.43], 0xffffff, { accent: true });
}
/** Around the middle of the door. */
export function foupDoor(k = new Kit(true), x = 0, y = 0) {
  const h = H / 2 - 0.07, w = W / 2 - 0.09;
  k.box([x - 0.045, x + 0.045], [y - h, y + h], [-w, w], 0xffffff, { accent: true, bevel: 0.02 });
  for (const s of [-1, 1]) {
    k.round(0.19, [x + 0.045, x + 0.075], y, s * 0.45, DARK, {}, 14).front(x + 0.08, [y - 0.035, y + 0.035], [s * 0.45 - 0.12, s * 0.45 + 0.12], WHITE);
    for (const v of [-0.6, 0.6]) k.front(x + 0.05, [y + v - 0.04, y + v + 0.04], [s * 0.4 - 0.25, s * 0.4 + 0.25], 0x909090, { accent: true });
  }
  return k;
}
/** The clear walls: open at the door and at the bottom. */
export const foupWalls = new THREE.BoxGeometry(D - 0.06, H - 0.1, W - 0.04).translate(0, H / 2 + 0.05, 0);
foupWalls.setIndex(Array.from(foupWalls.index!.array).filter((_, i) => Math.floor(i / 6) !== 0 && Math.floor(i / 6) !== 3));
export const clear = (color: THREE.ColorRepresentation, opacity: number) =>
  new THREE.MeshToonMaterial({ color, gradientMap: steps, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });

/** Built once for each colour, and for each number of wafers, which need shelves. */
const frames = once((key: string) => {
  const [color, shelves] = key.split('/').map(Number);
  const k = foupFrame();
  for (let i = 0; i < shelves; i++) for (const z of [-1, 1]) {
    const y = SLOT0 + i * pitchOf(shelves);
    k.box([-0.65, 0.45], [y - 0.03, y - 0.01], [z * 0.81 - 0.07, z * 0.81 + 0.07], LIGHT, { ink: false });
  }
  const model = k.build();
  tinted(model.near, color);
  return model;
});
const doors = once((color: number) => {
  const model = foupDoor().build();
  tinted(model.near, color);
  return model;
});
const walls = once((color: number) => clear(color, 0.3));
const hitGeo = new THREE.BoxGeometry(D + 0.3, H + 0.5, W + 0.4).translate(0, H / 2 + 0.1, 0);
const slotGeo = new THREE.CylinderGeometry(WAFER_R + 0.12, WAFER_R + 0.12, PITCH, 20);
/** Never drawn: only for finding out what was tapped. */
function target(geo: THREE.BufferGeometry, y = 0) {
  const m = new THREE.Mesh(geo);
  m.position.y = y;
  m.visible = false;
  return m;
}

/** Overhead vehicle, at its height under the rail and driving along Z. Without what hangs from it. */
export function vehicle() {
  const k = new Kit(true), y = RAIL_Y;
  // Two bogies whose wheels run on the rail.
  for (const z of [-0.6, 0.6]) {
    k.box([-0.2, 0.2], [y - 0.3, y - 0.16], [z - 0.2, z + 0.2], DARK, { ink: false });
    for (const s of [-1, 1]) k.box([s * 0.36 - 0.05, s * 0.36 + 0.05], [y - 0.3, y + 0.1], [z - 0.12, z + 0.12], STEEL).round(0.17, [s * 0.36 - 0.09, s * 0.36 + 0.09], y + 0.08, z, DARK, { ink: true }, 10);
  }
  k.box([-0.78, 0.78], [y - 0.95, y - 0.26], [-1.05, 1.05], WHITE, { bevel: 0.1, on: 'both' });
  // A dark visor with two lamps at either end: it looks where it is going, whichever way that is.
  k.ends(1.06, [-0.6, 0.6], [y - 0.74, y - 0.4], BLACK, { on: 'both' });
  for (const s of [-1, 1]) k.ends(1.07, [s * 0.36 - 0.13, s * 0.36 + 0.13], [y - 0.67, y - 0.47], 0x7fe3ff, { glow: 1 });
  for (const s of [-1, 1]) {
    k.box([-0.66, 0.66], [y - 0.95, y - 0.81], [s * 1.12 - 0.07, s * 1.12 + 0.07], YELLOW);
    for (let i = -2; i <= 2; i++) k.ends(1.2, [i * 0.26 - 0.06, i * 0.26 + 0.06], [y - 0.94, y - 0.82], BLACK);
    // Guards that keep the FOUP from falling.
    k.box([-0.42, 0.42], [y - 1.3, y - 0.95], [s * 1.12 - 0.05, s * 1.12 + 0.05], LIGHT);
  }
  k.flanks(0.79, [y - 0.8, y - 0.7], [-0.9, 0.9], 0x5ad1ff, { glow: 1, on: 'both' }).flanks(0.79, [y - 0.6, y - 0.38], [-0.15, 0.7], LIGHT);
  for (let i = 0; i < 4; i++) k.flanks(0.795, [y - 0.57, y - 0.41], [0 + i * 0.16, 0.08 + i * 0.16], DARK);
  return k.flanks(0.795, [y - 0.54, y - 0.44], [-0.75, -0.6], GREEN, { glow: 1.4 }).flanks(0.795, [y - 0.54, y - 0.44], [-0.5, -0.35], AMBER, { glow: 1 })
    .box([-0.45, 0.45], [y - 1.03, y - 0.95], [-0.5, 0.5], DARK, { ink: false });
}
/** What holds a FOUP by its flange, which is 0.12 below y. */
export function gripper(k = new Kit(true), y = 0) {
  k.box([-0.5, 0.5], [y - 0.06, y + 0.09], [-0.5, 0.5], DARK, { bevel: 0.03 }).box([-0.2, 0.2], [y + 0.09, y + 0.17], [-0.2, 0.2], STEEL, { ink: false });
  for (const s of [-1, 1]) k.box([s * 0.49 - 0.05, s * 0.49 + 0.05], [y - 0.2, y + 0.04], [-0.2, 0.2], YELLOW);
  return k;
}
/** Rail for the vehicles, from one z to the other. One for the hoists fades when the camera is above it, see `seeThrough`. */
export function makeRail(z0: number, z1: number, hoisted = false) {
  const k = new Kit(true), z: [number, number] = [z0, z1];
  k.box([-0.25, 0.25], [-0.125, 0.125], z, GREY, { bevel: 0.03 }).box([-0.32, 0.32], [-0.17, -0.1], z, LIGHT);
  const rail = solid(k.flanks(0.256, [-0.03, 0.05], z, BLUE).build(), true, hoisted);
  rail.castShadow = false;
  return rail;
}
/** Outline for the vehicles that pass by, up to where the haze begins to swallow it. */
export const farInk = inkOf(0.035, [50, 110]);

const vehicleModel = once(() => vehicle().build()), gripperModel = once(() => gripper().build());
const beltGeo = new Kit(true).box([-0.03, 0.03], [-0.5, 0.5], [-0.05, 0.05], BLACK).build().near;
const portModel = once(() => {
  const k = new Kit(), face = DOCK_X + D / 2 + 0.03;
  k.box([face - 0.95, face - 0.2], [0, 0.18], [-0.9, 0.9], DARK, { ink: false }).box([face - 0.95, face - 0.12], [0.12, PORT_Y - 0.14], [-0.95, 0.95], WHITE, { bevel: 0.07 });
  for (let i = 0; i < 4; i++) k.front(face - 0.11, [0.4 + i * 0.14, 0.47 + i * 0.14], [-0.6, 0.6], BLACK);
  k.ends(0.96, [face - 0.8, face - 0.25], [0.95, 1.05], AMBER);
  // The table, with the pins that a FOUP stands on.
  k.box([DOCK_X - 1.55, DOCK_X + 1.15], [PORT_Y - 0.17, PORT_Y], [-1, 1], DARK, { bevel: 0.04 });
  k.ends(1.006, [DOCK_X - 1.45, DOCK_X + 1.05], [PORT_Y - 0.115, PORT_Y - 0.055], AMBER, { glow: 1 });
  for (const [x, z] of [[-1.05, 0], [-0.1, -0.6], [-0.1, 0.6]]) k.drum(0.12, [PORT_Y, PORT_Y + 0.05], DOCK_X + x, z, LIGHT, {}, 10);
  // The frame that the door opens through.
  for (const s of [-1, 1]) {
    k.box([face - 0.08, face + 0.06], [0, 4], [s * 1.15 - 0.17, s * 1.15 + 0.17], WHITE, { bevel: 0.03 });
    k.front(face + 0.065, [0.4, 3.3], [s * 1.15 - 0.03, s * 1.15 + 0.03], GREY);
  }
  k.box([face - 0.1, face + 0.1], [3.45, 4.05], [-1.32, 1.32], WHITE, { bevel: 0.05 }).front(face + 0.105, [3.58, 3.92], [-0.62, 0.62], BLACK);
  [GREEN, AMBER, 0x5ad1ff].forEach((c, i) => k.front(face + 0.11, [3.68, 3.82], [-0.48 + i * 0.36, -0.24 + i * 0.36], c, { glow: i ? 1 : 1.3 }));
  return k.build();
});
export const makeLoadPort = () => solid(portModel(0));

export class Foup {
  readonly root = new THREE.Group();
  readonly hit: THREE.Mesh;
  readonly slots: { wafer: Wafer | null; hit: THREE.Mesh; y: number }[] = [];
  readonly door = new THREE.Group();

  /** wafers go in from the bottom slot up; pace speeds up every movement. */
  constructor(wafers: Wafer[], color: number, private pace: number) {
    this.root.add(solid(frames(`${color}/${wafers.length}`)), new THREE.Mesh(foupWalls, walls(color)));
    this.door.add(solid(doors(color)));
    this.door.position.set(D / 2, H / 2, 0);
    this.hit = target(hitGeo);
    this.root.add(this.door, this.hit);

    wafers.forEach((wafer, i) => {
      const y = SLOT0 + i * pitchOf(wafers.length);
      wafer.position.y = y;
      wafer.rotation.y = Math.random() * 0.3;
      const hit = target(slotGeo, y);
      hit.scale.y = pitchOf(wafers.length) / PITCH;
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
}

/** Overhead hoist vehicle that delivers FOUPs along the ceiling rail. */
export class Hoist {
  readonly root = new THREE.Group();
  private belts: THREE.Mesh[] = [];
  private gripper = solid(gripperModel(0), true, true);

  /** The vehicle keeps in line with its rail, which is turned by `heading` from the load port. */
  constructor(private pace: number, heading: number) {
    const body = solid(vehicleModel(0), true, true);
    body.rotation.y = heading;
    for (const z of [-0.35, 0.35]) {
      const b = new THREE.Mesh(beltGeo, overhead);
      b.position.z = z;
      this.belts.push(b);
      this.root.add(b);
    }
    this.root.add(body, this.gripper);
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
