import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clear, D, farInk, FOUP_COLORS, foupDoor, foupFrame, foupWalls, gripper, H, HANG_Y, makeRail, RAIL_Y, vehicle, W } from './foup';
import { HALF_WIDTH } from './fab';
import { camera } from './stage';
import { BLACK, GREY, Kit, steps, toon } from './toon';
import { Wreck } from './wreck';

const PER_LANE = 9;
/** Vehicles farther from the camera than this are drawn coarse; the outline has faded out by then (see `farInk`). */
const DETAIL = 110;
const NEAR = 30, FAR = -430, SPAN = NEAR - FAR;

/** What the batches need to know of a vehicle. */
type Car = { x: number; z: number; loaded: boolean; color: THREE.Color };
/** The lowest point of a vehicle, with a FOUP and without: that of the gripper. */
const bottomOf = (c: { loaded: boolean }) => (c.loaded ? HANG_Y : HANG_Y + H + 0.1);

/** Draws vehicles, most of them with a FOUP, all in a few instanced meshes. */
class Fleet {
  readonly root = new THREE.Group();
  private parts: { mesh: THREE.InstancedMesh; outline?: THREE.InstancedMesh; cargo: boolean; near: boolean }[] = [];

  constructor(private most: number) {
    const top = HANG_Y + H + 0.3;
    const body = gripper(vehicle(), top);
    for (const z of [-0.35, 0.35]) body.box([-0.03, 0.03], [top, RAIL_Y - 0.95], [z - 0.05, z + 0.05], BLACK, { ink: false });
    const model = body.build();
    this.add(model);
    this.batch(model.far, toon, false, false);
    const cargo = foupDoor(foupFrame(), D / 2, H / 2);
    // The wafers inside, seen from the side.
    for (let i = 0; i < 6; i++) cargo.box([-0.72, 0.72], [0.28 + i * 0.22, 0.31 + i * 0.22], [-0.72, 0.72], 0xb9a7e8, { ink: false });
    const lift = (g: THREE.BufferGeometry) => g.translate(0, HANG_Y, 0);
    const { near, ink } = cargo.build();
    this.add({ near: lift(near), ink: lift(ink) }, true);
    this.batch(lift(foupWalls.clone()), clear(0xffffff, 0.35), true);
    this.batch(lift(new Kit(true).box([-D / 2, D / 2], [0, H], [-W / 2, W / 2], 0xd0d0d0, { accent: true, on: 'far' }).build().far), toon, true, false);
  }

  /** A detailed model with its outline, which shares the instances. */
  private add({ near, ink }: { near: THREE.BufferGeometry; ink: THREE.BufferGeometry }, cargo = false) {
    const part = this.batch(near, toon, cargo);
    part.mesh.castShadow = true;
    part.outline = new THREE.InstancedMesh(ink, farInk, this.most);
    part.outline.instanceMatrix = part.mesh.instanceMatrix;
    part.outline.frustumCulled = false;
    this.root.add(part.outline);
  }
  private batch(geo: THREE.BufferGeometry, mat: THREE.Material, cargo: boolean, near = true) {
    const mesh = new THREE.InstancedMesh(geo, mat, this.most);
    mesh.frustumCulled = false; // The instances move, so the cached bounds would go stale.
    if (cargo && mat === toon) geo.setAttribute('accent', new THREE.InstancedBufferAttribute(new Float32Array(this.most * 3), 3));
    else if (cargo) mesh.setColorAt(0, new THREE.Color());
    const part: Fleet['parts'][number] = { mesh, cargo, near };
    this.parts.push(part);
    this.root.add(mesh);
    return part;
  }

  draw<T extends Car>(cars: readonly T[], place: (c: T, m: THREE.Matrix4) => void) {
    const m = new THREE.Matrix4();
    for (const { mesh, outline, cargo, near } of this.parts) {
      const accent = mesh.geometry.attributes.accent as THREE.InstancedBufferAttribute | undefined;
      let n = 0;
      for (const c of cars) {
        if ((cargo && !c.loaded) || Math.abs(c.z - camera.position.z) < DETAIL !== near) continue;
        place(c, m);
        mesh.setMatrixAt(n, m);
        if (accent) c.color.toArray(accent.array, n * 3);
        else if (cargo) mesh.setColorAt(n, c.color);
        n++;
      }
      mesh.count = n;
      if (outline) outline.count = n;
      for (const a of [mesh.instanceMatrix, mesh.instanceColor, accent]) if (a) a.needsUpdate = true;
    }
  }

}

/* ---------- The rails, and the carriers on them ---------- */

/** Between the middles of two vehicles, so that they do not touch. */
const ROOM = 2.8;
/** The crossing rails lead in and out between the tools at the sides. */
const EDGE = HALF_WIDTH + 4;
/** The radius of the corners, where a carrier changes from one direction of rails to the other. */
const CORNER = 3;
/** How far around the place where a carrier lands everyone is hit. */
export const CRUSH_R = 3.2;
const FALL = 26, LIE = 1.9, SHRINK = 0.35;
/** After this many seconds in a queue a carrier pushes on, so that none can block another for good. */
const PATIENCE = 4;

export type Carrier = Car & {
  /** Where it is heading, of length 1. */
  hx: number; hz: number;
  /** Units per second. */
  speed: number;
  /** The crossing rail it is on or turning onto, or off; null on the lanes along the corridor. */
  line: number | null;
  moving: boolean;
  waited: number;
  /** In a corner: around which point, from which angle, which way round, how far it has got, and where it ends up. */
  bend: { cx: number; cz: number; from: number; way: number; done: number; lane: number | null } | null;
};
type Falling = Car & { yaw: number; height: number; drop: number; driftX: number; driftZ: number; tilt: number; landed: number };

/**
 * Two lanes along the corridor, one in each direction, and rails from side to side. Carriers change from one to the
 * other where they meet, so nobody knows where one is going. A wafer makes a carrier fall; when it lands, the mode is told.
 */
export class Carriers {
  readonly root = new THREE.Group();
  readonly cars: Carrier[] = [];
  /** The share of the corners that are taken. */
  turns = 0.35;
  private lanes: { x: number; way: number; speed: number }[];
  private falling: Falling[] = [];
  private wreck = new Wreck();
  private fleet = new Fleet(PER_LANE * 2 + 12);
  private crossings = new THREE.Group();
  private next: number[] = [];
  private sent = 0;
  /** For each crossing rail, which way the next one to come in from the side runs. */
  private from: number[] = [];

  /**
   * away, back: x of the lane running away from the player and of the one coming back; both must keep off the hoist
   * rails. lines: z of the rails from side to side. pace: units per second on those. gap: seconds from one carrier
   * coming in from the side to the next, at least and at most.
   */
  constructor(away: number, back: number, private lines: readonly number[] = [], private pace = 4.5,
    private gap: [number, number] = [4, 8], private landed: (at: THREE.Vector3) => void = () => {}) {
    this.lanes = [{ x: away, way: -1, speed: 15 }, { x: back, way: 1, speed: 12 }];
    for (const { x } of this.lanes) {
      const rail = makeRail(FAR, NEAR);
      rail.position.set(x, RAIL_Y, 0);
      this.root.add(rail);
    }
    for (const z of lines) {
      const rail = makeRail(-EDGE - 1.5, EDGE + 1.5);
      rail.rotation.y = Math.PI / 2;
      rail.position.set(0, RAIL_Y, z);
      this.crossings.add(rail);
    }
    if (lines.length) this.crossings.add(corners(this.lanes.map((l) => l.x), lines));
    this.root.add(this.crossings, this.fleet.root, this.wreck.root);
    for (const lane of this.lanes) {
      for (let i = 0; i < PER_LANE; i++) this.enter(lane, NEAR - (i + 0.2 + Math.random() * 0.6) * (SPAN / PER_LANE));
    }
    this.reset(false);
  }
  private enter({ x, way, speed }: Carriers['lanes'][number], z: number) {
    this.cars.push({ x, z, hx: 0, hz: way, speed, line: null, moving: true, waited: 0, bend: null, loaded: Math.random() < 0.7, color: this.colour() });
  }
  private colour() { return new THREE.Color(FOUP_COLORS[this.sent++ % FOUP_COLORS.length]); }
  /** Whether the crossing rails are in use. */
  get on() { return this.crossings.visible; }
  /** Those on the crossing rails or in a corner to or from them, which move slowly enough to be aimed at. */
  get targets() { return this.cars.filter((c) => c.line !== null); }
  /** Uses the crossing rails or not, and clears away everything that is on them, falls or lies around. */
  reset(on: boolean) {
    this.crossings.visible = on;
    for (let i = this.cars.length - 1; i >= 0; i--) if (this.cars[i].line !== null) this.cars.splice(i, 1);
    this.falling = [];
    this.wreck.clear();
    this.next = this.lines.map((_, i) => 1.5 + i * 2);
    this.from = this.lines.map((_, i) => (i % 2 ? -1 : 1));
    this.draw();
  }

  /** How many pieces of wrecks are still around. */
  get pieces() { return this.wreck.count; }
  /** How many are on their way down or lie there. */
  get down() { return this.falling.length; }

  /** Where this carrier will be in so many seconds if it goes straight on, at the height of its middle. */
  ahead(c: Carrier, seconds: number, to: THREE.Vector3) {
    const far = c.moving ? c.speed * seconds : 0;
    return to.set(c.x + c.hx * far, HANG_Y + H * 0.8, c.z + c.hz * far);
  }
  /**
   * The carrier that a wafer at p touches, itself or its FOUP. seconds and margin: for a throw that is only being
   * thought about, where the carriers will be by then, and how much room to leave around them.
   */
  touching(p: THREE.Vector3, seconds = 0, margin = 0) {
    if (p.y > RAIL_Y + margin) return undefined;
    return this.cars.find((c) => {
      if (p.y < bottomOf(c) - 0.1 - margin) return false;
      const far = c.moving ? c.speed * seconds : 0, dx = p.x - c.x - c.hx * far, dz = p.z - c.z - c.hz * far;
      return Math.abs(dx * c.hx + dz * c.hz) < 1.6 + margin && Math.abs(dx * c.hz - dz * c.hx) < 1.8 + margin;
    });
  }
  /** Whether a wafer at p touches a carrier, which then falls. */
  hit(p: THREE.Vector3) {
    const c = this.touching(p);
    if (c) this.drop(c);
    return !!c;
  }
  drop(c: Carrier) {
    this.cars.splice(this.cars.indexOf(c), 1);
    // Those from the side carry on a little on their way.
    const on = c.line === null ? 0 : c.speed * 0.3, { x, z, loaded, color, hx, hz } = c;
    this.falling.push({ x, z, loaded, color, yaw: Math.atan2(hx, hz), height: 0, drop: 0, driftX: hx * on, driftZ: hz * on, tilt: 0, landed: 0 });
    if (this.falling.length > 3) this.falling.shift();
  }

  /** hold: no carrier may come onto the crossing rail at this z now. */
  update(dt: number, hold: (z: number) => boolean = () => false) {
    this.run(dt, hold);
    for (const f of this.falling) {
      if (f.landed) {
        f.landed += dt;
        continue;
      }
      f.drop += FALL * dt;
      f.height -= f.drop * dt;
      f.x = THREE.MathUtils.clamp(f.x + f.driftX * dt, -HALF_WIDTH + 1, HALF_WIDTH - 1);
      f.z += f.driftZ * dt;
      f.tilt += dt * 0.9;
      if (f.height > -bottomOf(f)) continue;
      f.landed = dt || 0.001;
      // The FOUP bursts, and the vehicle is left to lie there.
      this.wreck.smash(f.x, f.z, f.color);
      f.loaded = false;
      f.height = -bottomOf(f);
      this.landed(new THREE.Vector3(f.x, 0, f.z));
    }
    this.falling = this.falling.filter((f) => f.landed < LIE + SHRINK);
    this.wreck.update(dt);
    this.draw();
  }

  private run(dt: number, hold: (z: number) => boolean) {
    for (const c of this.cars) {
      // Waits for the one in the way; of two in each other's way, the one that came first goes.
      const blocker = this.cars.find((o) => o !== c && inWay(c, o) && (!inWay(o, c) || this.cars.indexOf(o) < this.cars.indexOf(c)));
      c.moving = !blocker || c.waited > PATIENCE;
      c.waited = blocker ? c.waited + dt : 0;
      if (c.moving && dt) this.move(c, c.speed * dt, hold);
    }
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (c.line !== null) {
        if (Math.abs(c.x) > EDGE && c.x * c.hx > 0) this.cars.splice(i, 1);
      } else if (c.z < FAR || c.z > NEAR) this.cars.splice(i, 1);
    }
    // Each lane is filled up again from its start.
    for (const lane of this.lanes) {
      const there = this.cars.filter((c) => c.line === null && c.hz === lane.way);
      const start = lane.way < 0 ? NEAR : FAR;
      if (there.length < PER_LANE && there.every((c) => Math.abs(c.z - start) > SPAN / PER_LANE / 2)) this.enter(lane, start);
    }
    if (!this.on) return;
    this.lines.forEach((z, line) => {
      if (this.cars.some((c) => c.line === line) || hold(z) || (this.next[line] -= dt) > 0) return;
      const way = this.from[line];
      this.from[line] = -way; // From either side in turn.
      this.cars.push({ x: -way * EDGE, z, hx: way, hz: 0, speed: this.pace, line, moving: true, waited: 0, bend: null, loaded: true, color: this.colour() });
      this.next[line] = this.gap[0] + Math.random() * (this.gap[1] - this.gap[0]);
    });
  }

  private move(c: Carrier, step: number, hold: (z: number) => boolean) {
    const b = c.bend;
    if (b) {
      b.done = Math.min(Math.PI / 2, b.done + step / CORNER);
      const a = b.from + b.way * b.done;
      c.x = b.cx + Math.cos(a) * CORNER;
      c.z = b.cz + Math.sin(a) * CORNER;
      c.hx = -Math.sin(a) * b.way;
      c.hz = Math.cos(a) * b.way;
      if (b.done < Math.PI / 2) return;
      c.hx = Math.round(c.hx);
      c.hz = Math.round(c.hz);
      c.bend = null;
      if (b.lane !== null) {
        c.line = null;
        c.speed = this.lanes[b.lane].speed;
      }
      return;
    }
    const x = c.x + c.hx * step, z = c.z + c.hz * step;
    if (this.on && (c.line === null ? this.turnOff(c, z, hold) : this.turnIn(c, x))) return;
    c.x = x;
    c.z = z;
  }
  /** From a lane onto a crossing rail, where the corner begins between c.z and z. */
  private turnOff(c: Carrier, z: number, hold: (z: number) => boolean) {
    const line = this.lines.findIndex((at) => passes(c.z, z, at - c.hz * CORNER));
    if (line < 0 || Math.random() > this.turns) return false;
    const at = this.lines[line], there = this.cars.filter((o) => o.line === line);
    // Only one way on a rail at a time, or two would meet head on. Mostly towards the middle.
    const way = there.length ? Math.sign(there[0].hx) || -Math.sign(c.x) : Math.random() < 0.75 ? -Math.sign(c.x) : Math.sign(c.x);
    if (there.length > 1 || hold(at) || there.some((o) => Math.hypot(o.x - c.x, o.z - at) < CORNER + ROOM)) return false;
    c.line = line;
    c.speed = this.pace;
    c.z = at - c.hz * CORNER;
    const from = way > 0 ? Math.PI : 0;
    // Round the point beside the start, turning until it heads along the rail.
    c.bend = { cx: c.x + way * CORNER, cz: c.z, from, way: way * c.hz, done: 0, lane: null };
    return true;
  }
  /** From a crossing rail into a lane, where the corner begins between c.x and x. */
  private turnIn(c: Carrier, x: number) {
    const lane = this.lanes.findIndex((l) => passes(c.x, x, l.x - c.hx * CORNER));
    if (lane < 0 || Math.random() > this.turns) return false;
    const l = this.lanes[lane], z = this.lines[c.line!];
    if (this.cars.some((o) => o !== c && Math.abs(o.x - l.x) < ROOM && Math.abs(o.z - z) < CORNER + ROOM * 2)) return false;
    c.x = l.x - c.hx * CORNER;
    c.bend = { cx: c.x, cz: c.z + l.way * CORNER, from: -l.way * Math.PI / 2, way: c.hx * l.way, done: 0, lane };
    return true;
  }

  private draw() {
    const at = new THREE.Matrix4(), turn = new THREE.Quaternion(), angles = new THREE.Euler(), size = new THREE.Vector3(), place = new THREE.Vector3();
    const all: (Car & Partial<Falling> & { hx?: number; hz?: number })[] = [...this.cars, ...this.falling];
    this.fleet.draw(all, ({ x, z, loaded, hx = 0, hz = 0, yaw = Math.atan2(hx, hz), height = 0, tilt = 0, landed = 0 }, m) => {
      const low = bottomOf({ loaded });
      // The vehicle bounces, tips over onto its side and in the end shrinks away.
      const hop = landed ? Math.abs(Math.sin(landed * 11)) * 1.3 * Math.exp(-5 * landed) : 0;
      const lean = landed ? tilt + (1.25 - tilt) * (1 - Math.exp(-9 * landed)) : tilt;
      const gone = Math.max(0.001, 1 - Math.max(0, landed - LIE) / SHRINK);
      turn.setFromEuler(angles.set(0, yaw, lean, 'YXZ'));
      m.compose(place.set(x, low + height + hop + (landed ? 0.5 * Math.sin(Math.min(lean, 1.25)) : 0), z), turn, size.setScalar(gone)).multiply(at.makeTranslation(0, -low, 0));
    });
  }
}

const passes = (from: number, to: number, at: number) => (at - from) * (at - to) <= 0 && from !== to;
/** Whether o is just ahead of c. */
function inWay(c: Carrier, o: Carrier) {
  const dx = o.x - c.x, dz = o.z - c.z, along = dx * c.hx + dz * c.hz;
  return along > 0 && along < ROOM + 0.6 && Math.abs(dx * c.hz - dz * c.hx) < ROOM * 0.8;
}

/** The curved rails of every place where the two directions meet, all in one mesh. */
function corners(lanes: number[], lines: readonly number[]) {
  const parts = lanes.flatMap((x) => lines.flatMap((z) => [-1, 1].flatMap((sx) => [-1, 1].map((sz) => {
    // A quarter ring from the lane to the rail, lying flat.
    const g = new THREE.TorusGeometry(CORNER, 0.16, 4, 8, Math.PI / 2).rotateX(Math.PI / 2);
    g.rotateY(sx < 0 ? (sz < 0 ? 0 : Math.PI / 2) : sz < 0 ? -Math.PI / 2 : Math.PI);
    return g.translate(x + sx * CORNER, RAIL_Y, z + sz * CORNER);
  }))));
  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshToonMaterial({ color: GREY, gradientMap: steps }));
}
