import * as THREE from 'three';
import { clear, D, farInk, FOUP_COLORS, foupDoor, foupFrame, foupWalls, gripper, H, HANG_Y, makeRail, RAIL_Y, vehicle, W } from './foup';
import { HALF_WIDTH } from './fab';
import { camera } from './stage';
import { BLACK, Kit, toon } from './toon';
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

/** OHT vehicles running along the ceiling rails, one lane in each direction. */
export class Traffic {
  readonly root = new THREE.Group();
  private cars: (Car & { speed: number })[] = [];
  private fleet = new Fleet(PER_LANE * 2);

  /** x positions of the lane running away from the player and of the one coming back. They must keep off the hoist rails. */
  constructor(away: number, back: number) {
    for (const { x, speed } of [{ x: away, speed: -15 }, { x: back, speed: 12 }]) {
      const rail = makeRail(FAR, NEAR);
      rail.position.set(x, RAIL_Y, 0);
      this.root.add(rail);
      const gap = SPAN / PER_LANE;
      for (let i = 0; i < PER_LANE; i++) {
        this.cars.push({ x, z: NEAR - (i + 0.2 + Math.random() * 0.6) * gap, speed, loaded: Math.random() < 0.7, color: new THREE.Color(FOUP_COLORS[this.cars.length % FOUP_COLORS.length]) });
      }
    }
    this.root.add(this.fleet.root);
    this.update(0);
  }

  update(dt: number) {
    for (const c of this.cars) {
      c.z += c.speed * dt;
      if (c.z < FAR) c.z += SPAN;
      else if (c.z > NEAR) c.z -= SPAN;
    }
    this.fleet.draw(this.cars, (c, m) => m.makeTranslation(c.x, 0, c.z));
  }

  /** The vehicle that a wafer at p touches, itself or its FOUP. */
  hit(p: THREE.Vector3) {
    return this.cars.find((c) => p.y < RAIL_Y && p.y > (c.loaded ? HANG_Y : RAIL_Y - 0.95)
      && Math.abs(p.x - c.x) < D / 2 + 0.6 && Math.abs(p.z - c.z) < 1.6);
  }
  /** Takes a vehicle off the rail, for one that falls in its place. It comes back from the end of its lane. */
  remove(c: { z: number; speed: number }) { c.z = c.speed < 0 ? NEAR : FAR; }
  /** Whether nobody in the lane at x passes z within this many seconds. */
  clearAt(x: number, z: number, seconds: number) {
    return !this.cars.some((c) => {
      const until = (z - c.z) / c.speed;
      return Math.abs(c.x - x) < ROOM && until > -ROOM / Math.abs(c.speed) && until < seconds + ROOM / Math.abs(c.speed);
    });
  }
  get lanes() { return [...new Set(this.cars.map((c) => c.x))]; }
}

/* ---------- Carriers that cross the corridor, and can be knocked down ---------- */

/** Between the middles of two vehicles, so that they do not touch where their rails cross. */
const ROOM = 2.8;
/** They come in and leave between the tools at the sides. */
const EDGE = HALF_WIDTH + 4;
/** How far around the place where a carrier lands everyone is hit. */
export const CRUSH_R = 3.2;
const FALL = 26, LIE = 1.9, SHRINK = 0.35;

type Falling = Car & { yaw: number; height: number; drop: number; drift: number; tilt: number; landed: number };

/** A rail from side to side, on which one carrier at a time crosses. A wafer makes it fall; when it lands, the mode is told. */
export class Crossing {
  readonly root = new THREE.Group();
  /** The one on the rail. */
  car: (Car & { speed: number; moving: boolean }) | null = null;
  private falling: Falling[] = [];
  private wreck = new Wreck();
  private fleet = new Fleet(4);
  private rail = new THREE.Group();
  private next = 0;
  private sent = 0;

  /** z: where the rail is; pace: units per second; gap: seconds from one carrier to the next, at least and at most. */
  constructor(readonly z: number, private pace: number, private gap: [number, number], private traffic: Traffic, private landed: (at: THREE.Vector3) => void) {
    const rail = makeRail(-EDGE - 1.5, EDGE + 1.5);
    rail.rotation.y = Math.PI / 2;
    rail.position.set(0, RAIL_Y, z);
    this.rail.add(rail);
    this.root.add(this.rail, this.fleet.root, this.wreck.root);
    this.reset(false);
  }
  /** Whether it is in use. */
  get on() { return this.rail.visible; }
  /** Clears away everything that hangs, falls or lies around. */
  reset(on: boolean) {
    this.rail.visible = on;
    this.car = null;
    this.falling = [];
    this.wreck.clear();
    this.next = 1.5;
    this.draw();
  }

  /** How many pieces of wrecks are still around. */
  get pieces() { return this.wreck.count; }

  /** Where the carrier will be in so many seconds, at the height of its middle. */
  ahead(seconds: number, to: THREE.Vector3) {
    const c = this.car!;
    return to.set(c.x + (c.moving ? c.speed * seconds : 0), HANG_Y + H * 0.8, c.z);
  }
  /** Whether a wafer at p touches the carrier on the rail, which then falls. */
  hit(p: THREE.Vector3) {
    const c = this.car;
    if (!c || p.y > RAIL_Y || p.y < bottomOf(c) - 0.1 || Math.abs(p.x - c.x) > 1.8 || Math.abs(p.z - c.z) > W / 2 + 0.7) return false;
    this.car = null;
    this.next = this.pause();
    this.fall(c, Math.PI / 2, c.speed * 0.3);
    return true;
  }
  /** Lets a vehicle fall from its rail. drift: how fast it goes on along X. */
  fall({ x, z, loaded, color }: Car, yaw = 0, drift = 0) {
    this.falling.push({ x, z, loaded, color, yaw, height: 0, drop: 0, drift, tilt: 0, landed: 0 });
    if (this.falling.length > 3) this.falling.shift();
  }
  private pause() { return this.gap[0] + Math.random() * (this.gap[1] - this.gap[0]); }

  /** hold: no carrier may come in now. */
  update(dt: number, hold = false) {
    this.run(dt, hold);
    for (const f of this.falling) {
      if (f.landed) {
        f.landed += dt;
        continue;
      }
      f.drop += FALL * dt;
      f.height -= f.drop * dt;
      f.x = THREE.MathUtils.clamp(f.x + f.drift * dt, -HALF_WIDTH + 1, HALF_WIDTH - 1);
      f.tilt += dt * 0.9;
      if (f.height > -bottomOf(f)) continue;
      f.height = -bottomOf(f);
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
  private run(dt: number, hold: boolean) {
    const c = this.car;
    if (!c) {
      if (!this.on || hold || (this.next -= dt) > 0) return;
      const speed = this.sent % 2 ? -this.pace : this.pace; // From either side in turn.
      this.car = { x: -Math.sign(speed) * EDGE, z: this.z, speed, moving: true, loaded: true, color: new THREE.Color(FOUP_COLORS[this.sent++ % FOUP_COLORS.length]) };
      return;
    }
    // Gives way to those on the rails along the corridor.
    const way = Math.sign(c.speed), passing = (ROOM * 2) / this.pace;
    c.moving = !this.traffic.lanes.some((x) => {
      const left = (x - c.x) * way - ROOM;
      return left >= 0 && left < this.pace * dt + 0.05 && !this.traffic.clearAt(x, c.z, passing);
    });
    if (c.moving) c.x += c.speed * dt;
    if (Math.abs(c.x) <= EDGE) return;
    this.car = null;
    this.next = this.pause();
  }
  private draw() {
    const at = new THREE.Matrix4(), turn = new THREE.Quaternion(), angles = new THREE.Euler(), size = new THREE.Vector3(), place = new THREE.Vector3();
    const all: (Car & Partial<Falling>)[] = this.car ? [this.car, ...this.falling] : this.falling;
    this.fleet.draw(all, ({ x, z, loaded, yaw = Math.PI / 2, height = 0, tilt = 0, landed = 0 }, m) => {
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
