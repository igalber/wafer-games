import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF_WIDTH } from './fab';

const HEIGHT = 4.95;
const HIT_R = 1.15;
/** A zombie this close to the robot's axis has reached it. */
export const REACH = 2.7;
/** Most zombies drawn at once, bodies included. */
const CAP = 96;
const MAX_BODIES = 30;
const FALL_TIME = 0.55, LIE_TIME = 6, SINK_TIME = 1.5;
const LIE_Y = 0.46;
const HIP = 2.35, SHOULDER = 3.72, LEG = 1.12, ARM = 0.82;

const { lerp, clamp } = THREE.MathUtils;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** Shortest way to turn between two angles. */
export const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
/** Heading from a to b: 0 is down the corridor (-Z), positive is to the right. */
export const bearing = (a: THREE.Vector3, b: THREE.Vector3) => Math.atan2(b.x - a.x, a.z - b.z);

/* ---------- Model. Faces +Z with the feet at the origin. All zombies are drawn from these geometries by instancing. ---------- */

const SUIT = 0xe6ebe6, SEAM = 0xa9b5b0, BOOT = 0xc4ccc8, GLOVE = 0x7f9f5a, MASK = 0x9fb9c4, LENS = 0x14100f, SKIN = 0x7fa05c, BLOOD = 0x7a0f1a;

function part(geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  geo.scale(sx, sy, sz).translate(x, y, z);
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  geo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  return geo;
}
/** Capsule hanging down from the origin. */
const limb = (r: number, len: number) => part(new THREE.CapsuleGeometry(r, len, 4, 12), SUIT, 0, -len / 2);

const torsoGeo = mergeGeometries([
  part(new THREE.CapsuleGeometry(0.52, 0.95, 6, 18), SUIT, 0, 3.02, 0, 1.08, 1, 0.78),
  part(new THREE.CylinderGeometry(0.3, 0.6, 0.42, 18), SUIT, 0, 3.98, 0, 1, 1, 0.85),
  part(new THREE.BoxGeometry(0.05, 1.5, 0.03), SEAM, 0, 3.05, 0.405),
  part(new THREE.CylinderGeometry(0.555, 0.555, 0.09, 18), SEAM, 0, 2.62, 0, 1.03, 1, 0.77),
  part(new THREE.SphereGeometry(0.24, 12, 8), BLOOD, -0.2, 3.45, 0.36, 1, 1.5, 0.35),
  part(new THREE.SphereGeometry(0.17, 12, 8), BLOOD, 0.24, 2.85, 0.36, 1.2, 0.9, 0.35),
]);
const headGeo = mergeGeometries([
  part(new THREE.SphereGeometry(0.41, 20, 16), SUIT, 0, 0.35, 0, 0.92, 1.08, 1),
  part(new THREE.SphereGeometry(0.3, 16, 12), SKIN, 0, 0.36, 0.15, 0.95, 1.05, 1),
  part(new THREE.BoxGeometry(0.5, 0.17, 0.14), LENS, 0, 0.44, 0.38),
  part(new THREE.SphereGeometry(0.17, 14, 10), 0x2a0509, 0, 0.16, 0.36, 1, 0.95, 0.5),
  // The face mask hangs torn from one ear.
  part(new THREE.SphereGeometry(0.2, 14, 10), MASK, -0.25, 0.02, 0.27, 0.9, 0.8, 0.6),
]);
const upperArmGeo = limb(0.19, ARM);
const foreArmGeo = mergeGeometries([limb(0.165, ARM * 0.8), part(new THREE.SphereGeometry(0.19, 12, 10), GLOVE, 0, -ARM, 0, 0.8, 1.2, 0.95)]);
const thighGeo = limb(0.29, LEG);
const shinGeo = mergeGeometries([
  limb(0.235, LEG * 0.85),
  part(new THREE.BoxGeometry(0.4, 0.24, 0.78), BOOT, 0, -LEG + 0.01, 0.14),
]);
const eyesGeo = mergeGeometries([-1, 1].map((x) => new THREE.SphereGeometry(0.055, 10, 8).translate(x * 0.12, 0.44, 0.46)));
const suitMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
const eyesMat = new THREE.MeshBasicMaterial({ color: 0xff3b1f });

const joint = (parent: THREE.Object3D, x = 0, y = 0) => {
  const o = new THREE.Object3D();
  o.position.set(x, y, 0);
  parent.add(o);
  return o;
};

/** What dropped a zombie: decides how the body flies and looks. */
export type Cause = 'wafer' | 'blast' | 'laser' | 'xray';

export class Zombie {
  private root = new THREE.Object3D();
  private torso = joint(this.root);
  private head = joint(this.torso, 0, 4.1);
  private arms = [-1, 1].map((s) => joint(this.torso, s * 0.68, SHOULDER));
  private fores = this.arms.map((a) => joint(a, 0, -ARM));
  private legs = [-1, 1].map((s) => joint(this.root, s * 0.28, HIP));
  private shins = this.legs.map((l) => joint(l, 0, -LEG));
  /** Joints in the order of Zombies.parts. */
  readonly joints = [[this.torso], [this.head], [this.head], this.arms, this.fores, this.legs, this.shins];
  readonly color = new THREE.Color().setHSL(rnd(0.12, 0.3), rnd(0.05, 0.25), rnd(0.72, 0.92));
  readonly position = this.root.position;
  private lane: number;
  private pace = rnd(0.85, 1.2);
  private gait = rnd(0, 6);
  private limp = rnd(0.2, 0.8);
  private reach = [rnd(-1.65, -1.2), rnd(-1.65, -1.2)];
  private tilt = rnd(-0.45, 0.45);
  // Set when down.
  private down = 0;
  private flash = 0;
  private from = { x: 0, z: 0, yaw: 0 };
  private push = new THREE.Vector2();
  private hop = 0;

  constructor(private speed: number) {
    this.root.rotation.order = 'YXZ';
    this.root.scale.setScalar(rnd(0.93, 1.05));
    const side = Math.random() < 0.5 ? -1 : 1;
    this.lane = side * rnd(1, 8);
    // They come out through the tool line at the side, so nobody pops into view.
    this.position.set(side * 12.8, 0, rnd(-105, -75));
    this.root.rotation.y = (-side * Math.PI) / 2;
  }
  /** Out from between the tools, where a wafer or a beam can reach. */
  get exposed() { return Math.abs(this.position.x) < HALF_WIDTH - 0.4; }
  get distance() { return Math.hypot(this.position.x, this.position.z); }
  get gone() { return this.down > LIE_TIME + SINK_TIME; }

  /** dir is the horizontal direction of the blow. */
  fell(dir: THREE.Vector2, cause: Cause) {
    this.from = { x: this.position.x, z: this.position.z, yaw: this.root.rotation.y };
    this.push.copy(dir).normalize();
    this.hop = cause === 'blast' ? rnd(2.5, 4.5) : 0;
    if (cause === 'laser' || cause === 'blast') this.color.multiplyScalar(0.25);
    if (cause === 'xray') this.flash = 0.5;
  }

  walk(dt: number) {
    const p = this.position;
    // First out to the lane, then straight for the robot.
    const entering = Math.abs(p.x) > Math.abs(this.lane);
    const yaw = entering ? Math.atan2(-Math.sign(p.x), 0.6) : Math.atan2(-p.x, -p.z);
    this.gait += dt * this.speed * this.pace * 1.35;
    // Lurches: quick on the good leg, slow on the bad one.
    const lurch = 1 + Math.sin(this.gait) * this.limp * 0.7;
    const step = this.speed * this.pace * lurch * dt;
    if (this.distance > REACH - 0.4) {
      p.x += Math.sin(yaw) * step;
      p.z += Math.cos(yaw) * step;
    }
    const sway = Math.sin(this.gait);
    this.root.rotation.y += turn(this.root.rotation.y, yaw + sway * 0.16) * (1 - Math.exp(-6 * dt));
    this.torso.rotation.set(0.16 + Math.abs(sway) * 0.06, 0, sway * 0.11);
    this.head.rotation.set(0.1 + Math.sin(this.gait * 0.7) * 0.12, Math.sin(this.gait * 0.4) * 0.2, this.tilt + sway * 0.08);
    for (const i of [0, 1]) {
      const swing = Math.sin(this.gait + i * Math.PI);
      const lift = Math.max(0, Math.cos(this.gait + i * Math.PI)) * (i ? 1 - this.limp * 0.8 : 1);
      this.legs[i].rotation.x = -swing * 0.38 - lift * 0.12;
      this.shins[i].rotation.x = 0.08 + lift * 0.6;
      this.arms[i].rotation.set(this.reach[i] + swing * 0.1, 0, (i ? -1 : 1) * 0.08);
      this.fores[i].rotation.x = -0.18 + Math.sin(this.gait * 1.3 + i * 2) * 0.14;
    }
    p.y = Math.abs(Math.cos(this.gait)) * 0.05;
  }

  /** Falls backwards, twitches, then sinks away. */
  lie(dt: number) {
    this.down += dt;
    this.flash = Math.max(0, this.flash - dt);
    const time = this.hop ? 0.8 : FALL_TIME;
    const k = Math.min(1, this.down / time), e = k * k, r = this.root;
    const slide = this.hop || 1;
    r.rotation.y = this.from.yaw + turn(this.from.yaw, Math.atan2(-this.push.x, -this.push.y)) * Math.min(1, k * 1.6);
    r.rotation.x = (-Math.PI / 2) * e;
    const x = this.from.x + this.push.x * slide * k;
    const sunk = Math.max(0, this.down - LIE_TIME) / SINK_TIME;
    r.position.set(
      Math.abs(this.from.x) < HALF_WIDTH ? clamp(x, 1 - HALF_WIDTH, HALF_WIDTH - 1) : x,
      LIE_Y * e + this.hop * 4 * k * (1 - k) - sunk * 1.6,
      this.from.z + this.push.y * slide * k,
    );
    const twitch = this.down < 3 ? Math.max(0, Math.sin(this.down * 9)) * (1 - this.down / 3) : 0;
    const pose = (o: THREE.Object3D, rx: number, y = 0, z = 0) => {
      const f = 1 - Math.exp(-7 * dt);
      o.rotation.set(lerp(o.rotation.x, rx, f), lerp(o.rotation.y, y, f), lerp(o.rotation.z, z, f));
    };
    pose(this.torso, 0);
    pose(this.head, 0.1, this.tilt * 1.5);
    pose(this.legs[0], 0.05, 0, -0.16);
    pose(this.shins[0], 0.06);
    pose(this.legs[1], -0.7 - twitch * 0.3, 0, 0.1);
    pose(this.shins[1], 1.3);
    pose(this.arms[0], -0.1 - twitch * 0.5, 0, -1.25);
    pose(this.arms[1], -0.1, 0, 1.6);
    for (const f of this.fores) pose(f, -0.3 - twitch * 0.5);
  }
  /** Tint for this frame: an X-ray victim lights up for a moment. */
  tint(out: THREE.Color) { return this.flash > 0 ? out.setRGB(0.5, 3, 4) : out.copy(this.color); }
  updateMatrix() { this.root.updateMatrixWorld(true); }
}

/** The horde. */
export class Zombies {
  readonly root = new THREE.Group();
  walking: Zombie[] = [];
  private bodies: Zombie[] = [];
  private parts = [torsoGeo, headGeo, eyesGeo, upperArmGeo, foreArmGeo, thighGeo, shinGeo].map((geo) => {
    const eyes = geo === eyesGeo;
    const paired = geo !== torsoGeo && geo !== headGeo && !eyes;
    const m = new THREE.InstancedMesh(geo, eyes ? eyesMat : suitMat, CAP * (paired ? 2 : 1));
    m.frustumCulled = false; // The instances move, so the cached bounds would go stale.
    m.castShadow = !eyes;
    m.count = 0;
    // Allocated up front, so that the shader is compiled with instance colours from the start.
    if (!eyes) m.setColorAt(0, new THREE.Color());
    this.root.add(m);
    return m;
  });

  /** Returns false when the floor is full; try again later. */
  spawn(speed: number) {
    if (this.walking.length >= CAP - MAX_BODIES) return false;
    this.walking.push(new Zombie(speed));
    return true;
  }
  clear() { this.walking = []; this.bodies = []; }

  /** The zombie a wafer at p is touching. */
  touching(p: THREE.Vector3) {
    if (p.y > HEIGHT) return undefined;
    return this.walking.find((z) => z.exposed && Math.hypot(z.position.x - p.x, z.position.z - p.z) < HIT_R);
  }
  drop(z: Zombie, dir: THREE.Vector2, cause: Cause) {
    this.walking = this.walking.filter((o) => o !== z);
    z.fell(dir, cause);
    this.bodies.push(z);
    if (this.bodies.length > MAX_BODIES) this.bodies.shift();
  }

  update(dt: number) {
    for (const z of this.walking) z.walk(dt);
    // Shoulder each other aside instead of merging.
    for (const a of this.walking) for (const b of this.walking) {
      if (a === b) continue;
      const dx = a.position.x - b.position.x, dz = a.position.z - b.position.z, d = Math.hypot(dx, dz);
      if (d > 0.001 && d < 1.7) {
        const s = ((1.7 - d) / d) * Math.min(1, 3 * dt);
        a.position.x += dx * s;
        a.position.z += dz * s;
      }
    }
    for (const z of this.bodies) z.lie(dt);
    this.bodies = this.bodies.filter((z) => !z.gone);
    this.draw();
  }

  private draw() {
    const all = [...this.walking, ...this.bodies];
    for (const z of all) z.updateMatrix();
    const c = new THREE.Color();
    this.parts.forEach((m, i) => {
      let n = 0;
      for (const z of all) {
        if (m.material === eyesMat && this.bodies.includes(z)) continue; // The light goes out.
        for (const j of z.joints[i]) {
          m.setMatrixAt(n, j.matrixWorld);
          if (m.instanceColor) m.setColorAt(n, z.tint(c));
          n++;
        }
      }
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
  }
}
