import * as THREE from 'three';
import { ARM, HEIGHT, HIP, LEG, makeSuit, part, SHOULDER, suitMat } from './suit';

const HIT_R = 1.1;
const SPEED = 4;
const COUNT = 10, FIRST_Z = -40, SPACING = 32, ROAM = 9;
const MAX_BODIES = 24;
const FALL_TIME = 0.65;
const LIE_Y = 0.46;

const { damp, lerp } = THREE.MathUtils;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/* Faces +Z with the feet at the origin. All people share these geometries. */
const suit = makeSuit({ suit: 0xf1f5f8, seam: 0xc3cfd8, boot: 0xdde5ea, glove: 0x6fa8dc, lens: 0x1b2a36, skin: 0xc99572 }, [], [
  part(new THREE.SphereGeometry(0.25, 14, 10), 0xa9d3ea, 0, 0.2, 0.25, 1, 0.75, 0.85),
]);
const woundGeo = new THREE.SphereGeometry(0.27, 16, 10).scale(1, 1.25, 0.32);
const woundMat = new THREE.MeshStandardMaterial({ color: 0x8e1220, roughness: 0.6 });

function mesh(geo: THREE.BufferGeometry, parent: THREE.Object3D, x = 0, y = 0) {
  const m = new THREE.Mesh(geo, suitMat);
  m.position.set(x, y, 0);
  m.castShadow = true;
  parent.add(m);
  return m;
}

class Person {
  readonly root = new THREE.Group();
  hurt = false;
  private torso = mesh(suit.torso, this.root);
  private head = mesh(suit.head, this.torso, 0, 4.1);
  private arms = [-1, 1].map((s) => mesh(suit.upperArm, this.torso, s * 0.68, SHOULDER));
  private fores = this.arms.map((a) => mesh(suit.foreArm, a, 0, -ARM));
  private legs = [-1, 1].map((s) => mesh(suit.thigh, this.root, s * 0.28, HIP));
  private shins = this.legs.map((l) => mesh(suit.shin, l, 0, -LEG));
  private side = Math.random() < 0.5 ? -1 : 1;
  private target = new THREE.Vector2();
  private pause = 0;
  private walked = 0;
  private gait = 0;
  private stride = 0;
  private clock = rnd(0, 9);
  // Set when hurt.
  private fall = 0;
  private from = { x: 0, z: 0, yaw: 0 };
  private push = new THREE.Vector2();

  constructor(readonly band: number, entering: boolean) {
    this.root.rotation.order = 'YXZ';
    // Replacements come in through the tool line at the side, so nobody pops into view.
    this.root.position.set(this.side * (entering ? 12 : rnd(6.5, 8.4)), 0, band + rnd(-ROAM, ROAM));
    this.choose(false);
    if (!entering) this.pause = rnd(0, 4);
  }

  private choose(mayCross = true) {
    if (mayCross && Math.random() < 0.45) this.side *= -1;
    this.target.set(this.side * rnd(5.5, 8.4), this.band + rnd(-ROAM, ROAM));
    this.walked = 0;
  }

  /** dir is the horizontal unit direction the wafer was travelling in. */
  knockDown(dir: THREE.Vector2) {
    this.hurt = true;
    const p = this.root.position;
    this.from = { x: p.x, z: p.z, yaw: this.root.rotation.y };
    this.push.copy(dir);
    const wound = new THREE.Mesh(woundGeo, woundMat);
    wound.position.set(0.2, 3.3, 0.36);
    this.torso.add(wound);
  }

  update(dt: number, bodies: Person[], lookAt: THREE.Vector3 | null) {
    this.clock += dt;
    if (this.hurt) this.lie(dt);
    else this.work(dt, bodies, lookAt);
  }

  private work(dt: number, bodies: Person[], lookAt: THREE.Vector3 | null) {
    const p = this.root.position;
    let yaw = (this.side * Math.PI) / 2; // Facing the tool.
    let moving = false;
    if (lookAt) yaw = Math.atan2(lookAt.x - p.x, lookAt.z - p.z);
    else if (this.pause > 0) {
      this.pause -= dt;
      if (this.pause <= 0) this.choose();
    } else {
      const dx = this.target.x - p.x, dz = this.target.y - p.z, d = Math.hypot(dx, dz);
      this.walked += dt;
      if (d < 0.2 || this.walked > 9) this.pause = rnd(1.5, 5);
      else {
        moving = true;
        yaw = Math.atan2(dx, dz);
        const step = Math.min(d, SPEED * dt);
        p.x += (dx / d) * step;
        p.z += (dz / d) * step;
        for (const b of bodies) b.keepClear(p);
      }
    }
    this.root.rotation.y += turn(this.root.rotation.y, yaw) * (1 - Math.exp(-7 * dt));

    this.stride = damp(this.stride, moving ? 1 : 0, 8, dt);
    this.gait += dt * 5.2;
    const busy = !moving && !lookAt;
    for (const i of [0, 1]) {
      const swing = Math.sin(this.gait + i * Math.PI) * this.stride;
      const lift = Math.max(0, Math.cos(this.gait + i * Math.PI)) * this.stride;
      this.legs[i].rotation.x = -swing * 0.5 - lift * 0.15;
      this.shins[i].rotation.x = lift * 0.75;
      // At a tool: hands up at the panel, tapping.
      const tap = busy ? -0.55 - Math.sin(this.clock * (3 + i)) * 0.06 : swing * 0.42;
      this.arms[i].rotation.x = damp(this.arms[i].rotation.x, tap, 9, dt);
      this.arms[i].rotation.z = (i ? 1 : -1) * 0.1;
      this.fores[i].rotation.x = damp(this.fores[i].rotation.x, busy ? -1.15 : -0.3, 9, dt);
    }
    this.head.rotation.x = damp(this.head.rotation.x, lookAt ? 0.35 : busy ? 0.18 : 0, 6, dt);
    p.y = Math.abs(Math.cos(this.gait)) * 0.05 * this.stride;
  }

  /** Falls backwards, then stays down: alive, hurt, holding the wound and barely moving. */
  private lie(dt: number) {
    this.fall = Math.min(1, this.fall + dt / FALL_TIME);
    const k = this.fall, e = k * k, r = this.root;
    const yaw = Math.atan2(-this.push.x, -this.push.y);
    r.rotation.y = this.from.yaw + turn(this.from.yaw, yaw) * Math.min(1, k * 1.6);
    r.rotation.x = (-Math.PI / 2) * e;
    r.position.set(this.from.x + this.push.x * k, LIE_Y * e, this.from.z + this.push.y * k);

    const t = this.clock;
    const ache = Math.sin(t * 0.9), breath = Math.sin(t * 2.1);
    const pose = (o: THREE.Object3D, x: number, y = 0, z = 0) => {
      const f = 1 - Math.exp(-7 * dt);
      o.rotation.x = lerp(o.rotation.x, x, f);
      o.rotation.y = lerp(o.rotation.y, y, f);
      o.rotation.z = lerp(o.rotation.z, z, f);
    };
    pose(this.legs[0], 0.1, 0, -0.12);
    pose(this.shins[0], 0.06);
    pose(this.legs[1], -0.95 + ache * 0.08, 0, 0.1);
    pose(this.shins[1], 1.7 - ache * 0.12);
    // One hand on the wound, the other reaching out and dropping back.
    pose(this.arms[1], -0.42, 0, 0.32);
    pose(this.fores[1], -0.55, 0, -1.75);
    pose(this.arms[0], 0.12 - Math.max(0, ache) * 0.35, 0, -1.25);
    pose(this.fores[0], -0.15 - Math.max(0, ache) * 0.4);
    pose(this.head, 0.12, Math.sin(t * 0.55) * 0.5);
    this.torso.scale.z = 1 + breath * 0.025;
  }

  /** Moves a walker's position out of the space this body covers. */
  private keepClear(p: THREE.Vector3) {
    const b = this.root.position;
    const along = THREE.MathUtils.clamp((p.x - b.x) * this.push.x + (p.z - b.z) * this.push.y, 0, HEIGHT);
    const dx = p.x - b.x - this.push.x * along, dz = p.z - b.z - this.push.y * along, d = Math.hypot(dx, dz);
    if (d > 0.001 && d < 1.5) {
      p.x += (dx / d) * (1.5 - d);
      p.z += (dz / d) * (1.5 - d);
    }
  }
}

/** Cleanroom staff in bunny suits. The injured stay on the floor for the rest of the session. */
export class Crew {
  readonly root = new THREE.Group();
  injured = 0;
  private working: Person[] = [];
  private bodies: Person[] = [];
  private alarm = 0;

  constructor() { this.staff(false); }

  /** Sends in a replacement for everyone who was hurt. */
  staff(entering = true) {
    for (let i = 0; i < COUNT; i++) {
      const band = FIRST_Z - i * SPACING;
      if (this.working.some((p) => p.band === band)) continue;
      const p = new Person(band, entering);
      this.working.push(p);
      this.root.add(p.root);
    }
  }

  /** Whether a wafer at p would come within this margin of hitting someone. */
  near(p: THREE.Vector3, margin: number) {
    return p.y <= HEIGHT && this.working.some(({ root }) => Math.hypot(root.position.x - p.x, root.position.z - p.z) < HIT_R + margin);
  }
  /** Knocks down whoever the wafer at p is touching, and returns where they stood. */
  hit(p: THREE.Vector3, v: THREE.Vector3): THREE.Vector3 | null {
    if (p.y > HEIGHT) return null;
    const i = this.working.findIndex(({ root }) => Math.hypot(root.position.x - p.x, root.position.z - p.z) < HIT_R);
    if (i < 0) return null;
    const [person] = this.working.splice(i, 1);
    const at = person.root.position.clone();
    person.knockDown(new THREE.Vector2(v.x, v.z).normalize());
    this.bodies.push(person);
    if (this.bodies.length > MAX_BODIES) this.bodies.shift()!.root.removeFromParent();
    this.injured++;
    this.alarm = 5;
    return at;
  }

  update(dt: number, camera: THREE.Vector3) {
    this.alarm = Math.max(0, this.alarm - dt);
    // Colleagues close by stop and look.
    const victim = this.alarm > 0 ? this.bodies[this.bodies.length - 1].root.position : null;
    for (const list of [this.working, this.bodies]) for (const p of list) {
      const z = p.root.position.z;
      p.update(dt, this.bodies, victim && Math.abs(victim.z - z) < 60 ? victim : null);
      p.root.visible = Math.abs(z - camera.z) < 240; // Beyond this the fog hides them.
    }
  }
}
