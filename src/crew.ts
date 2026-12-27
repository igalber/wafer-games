import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARM, ball, eye, HEIGHT, HIP, hood, joint, LEG, makeSuit, part, pill, SHOULDER, turn } from './suit';
import { dyedLit, dyedToon, fill, FOLD, makeBatch, NEAR, SHADED, SKIN, SUIT, WHITE } from './figure';

const HIT_R = 1.1;
const SPEED = 4;
const COUNT = 10, FIRST_Z = -40, SPACING = 32, ROAM = 9;
const MAX_BODIES = 24;
const FALL_TIME = 0.65;
const LIE_Y = 0.46;

const { damp, lerp } = THREE.MathUtils;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/* ---------- Model. Faces +Z with the feet at the origin. Same cartoon as the zombies, but clean, upright and with a mask on ---------- */

const SEAM = 0x9fb4c2, FRAME = 0x24303c, HAIR = 0x35261f, GLOVE = 0x3f8fe0, MASK = 0x8ccbf0, PLEAT = 0x5f9fc8, BLOOD = 0x9c1526;
/** Height of the neck joint. */
const NECK = 3.98;
/** Head geometry is modelled small. */
const headPart = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts).scale(1.3, 1.3, 1.3);

const suit = makeSuit({ seam: SEAM, boot: 0xdfe8ee, sole: 0x5c7486 }, [
  // Badge on a clip, and a pocket with a pen.
  part(new THREE.BoxGeometry(0.28, 0.36, 0.05), 0xffffff, 0.27, 3.15, 0.41), part(new THREE.BoxGeometry(0.28, 0.1, 0.06), 0x2f7fd0, 0.27, 3.28, 0.415),
  part(new THREE.BoxGeometry(0.11, 0.13, 0.06), 0xd9a67c, 0.2, 3.13, 0.415), part(new THREE.BoxGeometry(0.07, 0.1, 0.07), FRAME, 0.27, 3.37, 0.4),
  part(new THREE.BoxGeometry(0.32, 0.3, 0.05), FOLD, -0.28, 3.1, 0.385), part(pill(0.025, 0.2), 0xf2a81d, -0.2, 3.27, 0.42),
]);
const headGeo = headPart([
  ...hood(SEAM),
  part(ball(0.31), SUIT, 0, 0.12, -0.1, 1.12, 0.9, 1),
  // Mask with pleats, worn as it should be.
  part(new THREE.SphereGeometry(0.33, 14, 9), MASK, 0, 0.15, 0.2, 1.02, 0.68, 0.95),
  ...[0.2, 0.12, 0.04].map((y, i) => part(new THREE.TorusGeometry(0.325 - i * 0.02, 0.012, 3, 12, 2).rotateX(Math.PI / 2).rotateY(-Math.PI / 2 + 1 + Math.PI), PLEAT, 0, y, 0.2, 1, 1, 0.95)),
]);
const brow = (x: number, y: number, tilt: number) => part(pill(0.03, 0.13).rotateZ(Math.PI / 2 + tilt), HAIR, x, y, 0.45);
const lids = [-0.15, 0.15].map((x) => part(new THREE.SphereGeometry(0.155, 12, 4, 0, Math.PI * 2, 0, 0.9).rotateX(0.05), SKIN, x, 0.43, 0.36));
/** Bar of an eye that is squeezed shut. */
const squeeze = (x: number, y: number, tilt: number) => part(pill(0.026, 0.12).rotateZ(Math.PI / 2 + tilt), FRAME, x, y, 0.485);
/** What they look like at work, when a colleague was hit, and when it was them. The eyes take no shade. */
const MOODS = {
  calm: { eyes: headPart([...eye(-0.15, 0.43, 0.36, 0.138, 0.05, -0.05), ...eye(0.15, 0.43, 0.36, 0.138, -0.05, -0.05)]), rest: headPart([...lids, brow(-0.16, 0.62, 0.1), brow(0.16, 0.62, -0.1)]) },
  shocked: { eyes: headPart([...eye(-0.155, 0.45, 0.37, 0.165, 0, -0.1), ...eye(0.155, 0.45, 0.37, 0.165, 0, -0.1)]), rest: headPart([brow(-0.17, 0.67, 0.4), brow(0.17, 0.67, -0.4)]) },
  hurt: { eyes: null, rest: headPart([squeeze(-0.16, 0.47, -0.4), squeeze(-0.16, 0.4, 0.4), squeeze(0.16, 0.47, 0.4), squeeze(0.16, 0.4, -0.4), brow(-0.17, 0.6, 0.45), brow(0.17, 0.6, -0.45)]) },
};
type Mood = keyof typeof MOODS;
/** Eyewear; the last third of them goes without. */
const EYEWEAR = [
  // Safety glasses.
  headPart([
    ...[-0.155, 0.155].flatMap((x) => [part(new THREE.TorusGeometry(0.155, 0.022, 4, 14), FRAME, x, 0.43, 0.475), part(pill(0.02, 0.2).rotateX(Math.PI / 2), FRAME, Math.sign(x) * 0.32, 0.45, 0.36)]),
    part(new THREE.BoxGeometry(0.06, 0.03, 0.03), FRAME, 0, 0.45, 0.49),
  ]),
  // Goggles pushed up on the hood.
  headPart([
    part(new THREE.TorusGeometry(0.46, 0.04, 4, 16).rotateX(Math.PI / 2 - 0.35), FRAME, 0, 0.62, -0.04),
    ...[-0.15, 0.15].flatMap((x) => [
      part(new THREE.CylinderGeometry(0.135, 0.15, 0.1, 12).rotateX(Math.PI / 2 - 0.55), FRAME, x, 0.76, 0.32),
      part(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 12).rotateX(Math.PI / 2 - 0.55), 0x7fe0ff, x, 0.79, 0.365),
    ]),
  ]),
];
const foreGeo = mergeGeometries([
  part(new THREE.CapsuleGeometry(0.17, ARM * 0.55, 2, 9), SUIT, 0, -0.24),
  // Glove pulled over the sleeve.
  part(new THREE.CylinderGeometry(0.2, 0.17, 0.24, 10), GLOVE, 0, -0.6), part(new THREE.TorusGeometry(0.2, 0.03, 4, 10).rotateX(Math.PI / 2), 0x2a6cb4, 0, -0.49),
  part(ball(0.22), GLOVE, 0, -ARM - 0.06, 0, 1, 1.05, 0.75),
  ...[-0.14, 0, 0.14].map((x) => part(pill(0.075, 0.19).rotateZ(x * 0.8).rotateX(0.15), GLOVE, x, -ARM - 0.3, -0.01)),
]);
const woundGeo = part(new THREE.SphereGeometry(0.27, 14, 8), BLOOD, 0.02, 2.88, 0.37, 1.1, 1.1, 0.32);

/** Suits by job, and skin and eyes. */
const SUITS = [0xffffff, 0xffffff, 0xc4e2ff, 0xd2f5e2], SKINS = [0xf3c9a5, 0xdda377, 0xb87a4e, 0x8a5636, 0x63402c], EYES = [0x5a3a22, 0x3f7fc0, 0x4d8a50];

/** The meshes that draw everybody. There is one set, which moves on to each new crew. */
const drawing = new THREE.Group();
const MOST = COUNT + MAX_BODIES;
/** How many of a part everybody has. */
const parted = (i: number) => (i > 1 ? 2 : 1);
const parts = [suit.torso, headGeo, suit.upperArm, foreGeo, suit.thigh, suit.shin].map((geo, i) => makeBatch(drawing, geo, dyedToon, MOST * parted(i), true, true, true));
/** What only some of them have. Eyes take no shade, and nothing here casts a shadow. */
const worn = [
  ...(Object.keys(MOODS) as Mood[]).flatMap((mood) => {
    const has = (p: Person) => p.mood === mood, { eyes, rest } = MOODS[mood];
    return [...(eyes ? [{ has, batch: makeBatch(drawing, eyes, dyedLit, MOST, false) }] : []), { has, batch: makeBatch(drawing, rest, dyedToon, MOST, false) }];
  }),
  ...EYEWEAR.map((geo, i) => ({ has: (p: Person) => p.eyewear === i, batch: makeBatch(drawing, geo, dyedToon, MOST, false) })),
];
const wounds = makeBatch(drawing, woundGeo, dyedToon, MAX_BODIES, false);

const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

class Person {
  readonly root = new THREE.Object3D();
  hurt = false;
  mood: Mood = 'calm';
  readonly eyewear = Math.floor(rnd(0, EYEWEAR.length + 1));
  readonly suit = new THREE.Color(pick(SUITS));
  readonly skin = new THREE.Color(pick(SKINS));
  readonly glow = new THREE.Color(pick(EYES));
  readonly torso = joint(this.root);
  readonly head = joint(this.torso, 0, NECK);
  private arms = [-1, 1].map((s) => joint(this.torso, s * 0.68, SHOULDER));
  private fores = this.arms.map((a) => joint(a, 0, -ARM));
  private legs = [-1, 1].map((s) => joint(this.root, s * 0.28, HIP));
  private shins = this.legs.map((l) => joint(l, 0, -LEG));
  /** Joints in the order of `parts`. */
  readonly joints = [[this.torso], [this.head], this.arms, this.fores, this.legs, this.shins];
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
  }

  update(dt: number, bodies: Person[], lookAt: THREE.Vector3 | null) {
    this.clock += dt;
    this.mood = this.hurt ? 'hurt' : lookAt ? 'shocked' : 'calm';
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

  constructor() {
    this.root.add(drawing);
    this.staff(false);
  }

  /** Sends in a replacement for everyone who was hurt. */
  staff(entering = true) {
    for (let i = 0; i < COUNT; i++) {
      const band = FIRST_Z - i * SPACING;
      if (this.working.some((p) => p.band === band)) continue;
      this.working.push(new Person(band, entering));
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
    return this.injure(this.working[i], new THREE.Vector2(v.x, v.z));
  }
  /** Knocks down everyone this near to where something fell, and returns where they stood. */
  crush(at: THREE.Vector3, radius: number) {
    return this.working.filter(({ root }) => Math.hypot(root.position.x - at.x, root.position.z - at.z) < radius)
      .map((p) => this.injure(p, new THREE.Vector2(p.root.position.x - at.x, p.root.position.z - at.z)));
  }
  /** dir: the way they are pushed. */
  private injure(person: Person, dir: THREE.Vector2) {
    this.working.splice(this.working.indexOf(person), 1);
    const at = person.root.position.clone();
    person.knockDown(dir.normalize());
    this.bodies.push(person);
    if (this.bodies.length > MAX_BODIES) this.bodies.shift();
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
    }
    this.draw(camera);
  }

  private draw(camera: THREE.Vector3) {
    // Beyond this the fog hides them, and the camera always looks down the corridor, so it never sees those behind it.
    const away = (p: Person) => Math.abs(p.root.position.z - camera.z);
    const seen = [...this.working, ...this.bodies].filter((p) => away(p) < 240 && p.root.position.z < camera.z + 8).sort((a, b) => away(a) - away(b));
    const close = seen.filter((p) => away(p) < NEAR), shaded = seen.filter((p) => away(p) < SHADED).length;
    for (const p of seen) p.root.updateMatrixWorld(true);
    parts.forEach((batch, i) => fill(batch, (add) => {
      for (const p of seen) for (const j of p.joints[i]) add(p, j.matrixWorld, WHITE);
    }, { inked: close.length * parted(i), shaded: shaded * parted(i) }));
    for (const { has, batch } of worn) fill(batch, (add) => {
      for (const p of close) if (has(p)) add(p, p.head.matrixWorld, WHITE);
    });
    fill(wounds, (add) => {
      for (const p of seen) if (p.hurt) add(p, p.torso.matrixWorld, WHITE);
    });
  }
}
