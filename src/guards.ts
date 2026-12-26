import * as THREE from 'three';
import { GUARDS, type GuardId, IONIZER, RAID } from './balance';
import { CEILING, HALF_WIDTH } from './fab';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AMBER, BLACK, COPPER, DARK, GREEN, Kit, LIGHT, RED, slashes, solid, STEEL, VIOLET, WHITE, YELLOW } from './toon';
import { tween } from './tween';
import type { Zombie, Zombies } from './zombies';

/** Half the distance between the posts. A line works across the whole corridor all the same. */
const SPAN = 6.2;
function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/** One line in front of the robot. It takes a single zombie, and is then spent until it is armed again. */
class Guard {
  readonly root = new THREE.Group();
  armed = false;
  /** Seconds until it is armed again by itself; 0 when it waits for the next wave. */
  private wait = 0;
  /** pose: 1 is armed, 0 is spent. */
  constructor(readonly id: GuardId, private pose: (k: number) => void) {
    this.root.position.z = GUARDS[id].line;
  }
  set(owned: boolean) {
    this.root.visible = this.armed = owned;
    this.wait = 0;
    this.pose(1);
  }
  arm() {
    if (!this.root.visible || this.armed) return;
    this.armed = true;
    void tween(0.5, this.pose);
  }
  /** turn: seconds that it takes to be armed again, in a run without waves. */
  spend(turn: number) {
    this.armed = false;
    this.wait = turn;
    void tween(0.2, (k) => this.pose(1 - k));
  }
  update(dt: number) {
    if (this.wait > 0 && (this.wait -= dt) <= 0) this.arm();
  }
}

function curtain() {
  const heights = Array.from({ length: 8 }, (_, i) => 0.4 + i * 0.4);
  const beams = new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
  const guard = new Guard('curtain', (k) => { beams.opacity = 0.7 * k; });
  const k = new Kit(true);
  for (const s of [-1, 1]) {
    const x = s * SPAN, inner = s * (SPAN - 0.24);
    k.box([x - 0.4, x + 0.4], [0, 0.16], [-0.4, 0.4], DARK, { bevel: 0.03 })
      .box([x - 0.22, x + 0.22], [0.16, 3.6], [-0.22, 0.22], YELLOW, { bevel: 0.05 })
      .box([x - 0.25, x + 0.25], [3.52, 3.7], [-0.25, 0.25], DARK, { bevel: 0.03 })
      .drum(0.13, [3.7, 3.95], x, 0, RED, { glow: 1 }, 10)
      // Row of lenses that the beams come from.
      .box([inner - 0.04, inner + 0.04], [0.22, 3.42], [-0.13, 0.13], BLACK, { ink: false })
      // Toward the player: a black panel with lamps, and stripes at the foot.
      .face(0.226, [x - 0.12, x + 0.12], [2.5, 3.3], BLACK).face(0.232, [x - 0.06, x + 0.06], [3.08, 3.2], GREEN, { glow: 1 }).face(0.232, [x - 0.06, x + 0.06], [2.86, 2.98], AMBER, { glow: 1.5 }).face(0.232, [x - 0.06, x + 0.06], [2.64, 2.76], RED, { glow: 1 })
      .add(slashes(0.6, 0.34, 2).rotateZ(Math.PI / 2).translate(x, 0.6, 0.226), BLACK);
    for (const y of heights) k.add(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 10).rotateZ(Math.PI / 2).translate(inner - s * 0.05, y, 0), RED, { glow: 1 });
  }
  const rays = mergeGeometries(heights.map((y) => new THREE.BoxGeometry(SPAN * 2 - 0.5, 0.045, 0.045).translate(0, y, 0)));
  guard.root.add(solid(k.build()), new THREE.Mesh(rays, beams));
  return guard;
}
/** Two booms that meet in the middle and are flung up when they strike. */
function bar() {
  const booms: THREE.Group[] = [];
  const guard = new Guard('bar', (k) => booms.forEach((b, i) => { b.rotation.z = (i ? -1 : 1) * (1 - k) * 1.05; }));
  const cabinets = new Kit(true), HINGE = 1.35, long = SPAN - 0.05;
  for (const s of [-1, 1]) {
    const x = s * SPAN;
    cabinets.box([x - 0.42, x + 0.42], [0, 0.12], [-0.42, 0.42], BLACK)
      .box([x - 0.34, x + 0.34], [0.12, 1.62], [-0.34, 0.2], WHITE, { bevel: 0.05 })
      .drum(0.15, [1.62, 1.68], x, -0.07, DARK, { ink: false }, 12).drum(0.12, [1.68, 1.9], x, -0.07, AMBER, { glow: 1.3 + s * 0.2 }, 12)
      .face(0.206, [x - 0.24, x + 0.24], [0.3, 0.52], DARK).face(0.206, [x - 0.24, x + 0.24], [0.62, 0.84], YELLOW).add(slashes(0.44, 0.22, 3).translate(x, 0.73, 0.212), BLACK);
    for (const y of [0.35, 0.41, 0.47]) cabinets.face(0.212, [x - 0.2, x + 0.2], [y - 0.012, y + 0.012], STEEL);

    // The boom runs from its hinge toward the middle, in front of the cabinet.
    const to = -s * long, mid = to / 2;
    const k = new Kit(true).box([Math.min(0, to), Math.max(0, to)], [-0.17, 0.17], [0.22, 0.4], YELLOW, { bevel: 0.03 })
      .add(slashes(long - 0.3, 0.28, 11).translate(mid, 0, 0.406), BLACK).add(slashes(long - 0.3, 0.28, 11).rotateY(Math.PI).translate(mid, 0, 0.214), BLACK)
      .add(new THREE.CylinderGeometry(0.27, 0.27, 0.24, 14).rotateX(Math.PI / 2).translate(0, 0, 0.33), DARK, { ink: true })
      .add(new THREE.CircleGeometry(0.1, 10).translate(0, 0, 0.456), AMBER, { glow: 1 });
    // No entry.
    if (s < 0) {
      k.add(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 20).rotateX(Math.PI / 2).translate(to, 0, 0.46), WHITE, { ink: true });
      for (const z of [0, Math.PI]) k.add(new THREE.CircleGeometry(0.36, 20).translate(0, 0, 0.046).rotateY(z).translate(to, 0, 0.46), RED).add(new THREE.PlaneGeometry(0.48, 0.13).translate(0, 0, 0.052).rotateY(z).translate(to, 0, 0.46), WHITE);
    }
    const boom = new THREE.Group();
    boom.position.set(x, HINGE, 0);
    boom.add(solid(k.build()));
    guard.root.add(boom);
    booms.push(boom);
  }
  guard.root.add(solid(cabinets.build()));
  return guard;
}
function mat() {
  const live = new THREE.MeshBasicMaterial({ color: 0x3ad0ff });
  const on = new THREE.Color(0x3ad0ff), off = new THREE.Color(0x27333c);
  const guard = new Guard('mat', (k) => { live.color.lerpColors(off, on, k); });
  const half = SPAN - 1.5;
  const flat = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.rotateX(-Math.PI / 2).translate(x, y, z);
  const k = new Kit().box([-half - 0.28, half + 0.28], [0, 0.07], [-1.08, 1.08], YELLOW);
  for (const s of [-1, 1]) {
    k.add(flat(slashes(half * 2 + 0.5, 0.24, 26), 0, 0.078, s * 0.95), BLACK);
    k.add(flat(slashes(1.66, 0.24, 4).rotateZ(Math.PI / 2), s * (half + 0.14), 0.078, 0), BLACK);
  }
  // Rubber with ribs, and prints of the boots it waits for.
  k.box([-half + 0.1, half - 0.1], [0.08, 0.13], [-0.7, 0.7], DARK, { ink: false });
  for (let x = -half + 0.35; x < half - 0.2; x += 0.35) k.add(flat(new THREE.PlaneGeometry(0.06, 1.3), x, 0.135, 0), BLACK);
  [-3.2, -1.1, 1.1, 3.2].forEach((x) => [-1, 1].forEach((s) => {
    const z = s * 0.14;
    k.add(flat(new THREE.CircleGeometry(0.17, 12).scale(1, 1.5, 1), x + s * 0.23, 0.142, z + 0.1), YELLOW).add(flat(new THREE.CircleGeometry(0.13, 10), x + s * 0.23, 0.142, z - 0.3), YELLOW);
  }));
  guard.root.add(solid(k.build()));
  add(guard.root, new THREE.BoxGeometry(half * 2, 0.05, 1.6), live, 0, 0.075);
  return guard;
}

/** The safety devices in front of the robot, from the farthest to the nearest. */
export class Guards {
  readonly root = new THREE.Group();
  readonly all = [curtain(), bar(), mat()];
  constructor(private strike: (z: Zombie, id: GuardId) => void) {
    this.root.add(...this.all.map((g) => g.root));
  }
  private turn = 0;
  /** turn: as in `Guard`, or 0 with waves, where `arm` does it. */
  reset(owned: (id: GuardId) => boolean, turn = 0) {
    this.turn = turn;
    for (const g of this.all) g.set(owned(g.id));
  }
  update(dt: number) { for (const g of this.all) g.update(dt); }
  arm() { for (const g of this.all) g.arm(); }
  /** Strikes the first zombie over each line that is still armed. */
  watch(zombies: Zombies) {
    for (const g of this.all) {
      const z = g.armed && zombies.walking.find((o) => o.position.z > g.root.position.z);
      if (!z) continue;
      g.spend(this.turn);
      this.strike(z, g.id);
    }
  }
}

/** How far the broken bar hangs down, in radians, and the colour of the curtain of ions. */
const SAG = 0.13, VIOLET_LIGHT = 0x8a5cff;
const IONS = 220, SPARKS = 60, TOP = CEILING - 0.6;
/** A white bar with a row of needles. What glows on it is apart, as it goes out when the bar breaks: the lamps, and the line on the floor. */
function ionizerModel() {
  const w = HALF_WIDTH;
  const k = new Kit(true).box([-w, w], [TOP + 0.05, TOP + 0.55], [-0.35, 0.35], WHITE, { bevel: 0.05 });
  for (let x = -w + 0.7; x < w; x += 0.78) k.add(new THREE.ConeGeometry(0.1, 0.42, 6).rotateX(Math.PI).translate(x, TOP - 0.22, 0), COPPER, { ink: true });
  for (const s of [-1, 1]) {
    k.face(0.356, s > 0 ? [w - 2, w - 0.1] : [-w + 0.1, -w + 2], [TOP + 0.12, TOP + 0.48], YELLOW).add(slashes(1.8, 0.36, 5).translate(s * (w - 1.05), TOP + 0.3, 0.362), BLACK);
    k.box([s * 5 - 0.5, s * 5 + 0.5], [TOP + 0.02, CEILING], [-0.42, 0.42], STEEL, { bevel: 0.04 }).face(0.426, [s * 5 - 0.32, s * 5 + 0.32], [TOP + 0.16, TOP + 0.44], DARK)
      .face(0.432, [s * 5 + 0.02, s * 5 + 0.24], [TOP + 0.27, TOP + 0.33], LIGHT);
  }
  const lamps = mergeGeometries([
    new THREE.BoxGeometry(w * 2 - 0.4, 0.1, 0.4).translate(0, TOP + 0.01, 0),
    new THREE.PlaneGeometry(w * 2 - 4.4, 0.12).translate(0, TOP + 0.3, 0.356),
    ...[-1, 1].map((s) => new THREE.PlaneGeometry(0.16, 0.12).translate(s * 5 - 0.16, TOP + 0.3, 0.432)),
  ]);
  return { bar: k.build(), lamps, line: new THREE.BoxGeometry(w * 2, 0.03, 0.5).translate(0, 0.025, 0) };
}
const additive = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false } as const;
/** What the ionizer tells: someone was slowed, a saboteur's blow has landed, or it is broken. */
export type IonizerNews = 'slowed' | 'struck' | 'broken';
/** A bar of needles under the ceiling that rains ions across the corridor. It never runs out, but saboteurs can put it out of service until the wave is over. */
export class Ionizer {
  readonly root = new THREE.Group();
  /** Out of service. */
  broken = false;
  /** As in `Guards`: seconds until it works again by itself, or 0 with waves, where `repair` does it. */
  private turn = 0;
  private wait = 0;
  /** How near the furthest saboteur is to breaking it, from 0 to 1; 0 when nobody is at it. */
  danger = 0;
  private ions: THREE.Points;
  private haze = new THREE.MeshBasicMaterial({ color: VIOLET_LIGHT, opacity: 0.13, side: THREE.DoubleSide, ...additive });
  private lamp = new THREE.MeshBasicMaterial({ color: VIOLET });
  /** Hangs by its left end when broken. */
  private bar = new THREE.Group();
  private sag = 0;
  private jolt = 0;
  private clock = 0;
  private sparks: { points: THREE.Points; v: Float32Array; life: Float32Array; next: number };
  constructor(private tell: (news: IonizerNews) => void = () => {}) {
    this.root.position.z = IONIZER.line;
    const { bar, lamps, line } = ionizerModel();
    const hinge = new THREE.Vector3(-HALF_WIDTH, TOP + 0.55, 0);
    const hung = new THREE.Group();
    hung.position.copy(hinge).negate();
    hung.add(solid(bar, false), new THREE.Mesh(lamps, this.lamp));
    this.bar.position.copy(hinge);
    this.bar.add(hung);
    this.root.add(this.bar, new THREE.Mesh(line, this.lamp));
    add(this.root, new THREE.PlaneGeometry(HALF_WIDTH * 2, TOP), this.haze, 0, TOP / 2);
    const dots = (at: number[], color: number, size: number) => {
      const p = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)), new THREE.PointsMaterial({ color, size, opacity: 0.85, ...additive }));
      this.root.add(p);
      return p;
    };
    this.ions = dots(Array.from({ length: IONS }, () => [(Math.random() * 2 - 1) * HALF_WIDTH, Math.random() * TOP, (Math.random() - 0.5) * 1.4]).flat(), 0xd9c2ff, 0.28);
    this.sparks = { points: dots(Array.from({ length: SPARKS * 3 }, () => -99), 0xffd36a, 0.5), v: new Float32Array(SPARKS * 3), life: new Float32Array(SPARKS), next: 0 };
    this.sparks.points.frustumCulled = false; // They fly out of the bounds of the first frame.
  }
  reset(owned: boolean, turn = 0) {
    this.root.visible = owned;
    this.turn = turn;
    this.broken = false;
    this.danger = this.sag = this.jolt = 0;
    this.sparks.life.fill(0);
    this.show(0);
  }
  /** Back in service, for a new wave. */
  repair() { this.broken = false; }
  /** Slows whoever has passed, and lets the saboteurs do their work. */
  update(dt: number, zombies: Zombies) {
    if (this.broken && this.turn && (this.wait -= dt) <= 0) this.repair();
    const works = this.root.visible && !this.broken;
    this.danger = 0;
    for (const z of zombies.walking) {
      if (!works) z.raiding = false; // Nothing left to break: on to the robot.
      if (!works || z.ionized || z.way) continue;
      if (z.hammering) {
        this.danger = Math.max(this.danger, 0.01, Math.min(1, z.hammered / RAID.time));
        if (z.blow) {
          this.spark(z.position.x, 14);
          this.jolt = 1;
          this.tell('struck');
        }
      } else if (z.position.z >= IONIZER.line) {
        z.ionized = true;
        this.tell('slowed');
      }
    }
    if (this.danger >= 1) {
      this.broken = true;
      this.wait = this.turn;
      this.danger = 0;
      for (const z of zombies.walking) z.raiding = false;
      for (let x = -8; x <= 8; x += 4) this.spark(x, 10);
      this.tell('broken');
    }
    if (this.root.visible) this.show(dt);
  }
  /** Throws sparks from the bar at x. */
  private spark(x: number, n: number) {
    const { points, v, life } = this.sparks, p = points.geometry.attributes.position;
    const y = TOP - 0.2 - Math.sin(this.sag) * (x + HALF_WIDTH);
    for (let k = 0; k < n; k++) {
      const i = this.sparks.next = (this.sparks.next + 1) % SPARKS;
      p.setXYZ(i, x, y, 0.4);
      v.set([(Math.random() - 0.5) * 11, Math.random() * 5 - 2, (Math.random() - 0.3) * 8], i * 3);
      life[i] = 0.5 + Math.random() * 0.4;
    }
  }
  private show(dt: number) {
    this.clock += dt;
    this.jolt = Math.max(0, this.jolt - dt * 3);
    // Falls to its place, and is pulled up again.
    this.sag = Math.min(SAG, Math.max(0, this.sag + (this.broken ? 0.35 : -0.15) * dt));
    this.bar.rotation.z = -this.sag + Math.sin(this.clock * 60) * 0.012 * this.jolt;
    const alert = this.danger > 0 && this.clock % 0.4 < 0.2, dying = this.broken && this.clock % 1.7 < 0.08;
    this.lamp.color.setHex(alert ? RED : this.broken && !dying ? 0x241f30 : VIOLET);
    this.haze.color.setHex(alert ? RED : VIOLET_LIGHT);
    this.haze.opacity = this.broken ? 0 : alert ? 0.2 : 0.13;
    this.ions.visible = !this.broken;
    const p = this.ions.geometry.attributes.position;
    if (!this.broken) for (let i = 0; i < IONS; i++) p.setY(i, (p.getY(i) - (3 + (i % 5)) * dt + TOP) % TOP);
    p.needsUpdate = true;
    if (dying && Math.random() < dt * 12) this.spark((Math.random() * 2 - 1) * 9, 8);
    const { points, v, life } = this.sparks, at = points.geometry.attributes.position;
    points.visible = life.some((t) => t > 0);
    if (!points.visible) return;
    for (let i = 0; i < SPARKS; i++) {
      if (life[i] <= 0) at.setY(i, -99);
      else {
        life[i] -= dt;
        v[i * 3 + 1] -= 22 * dt;
        at.setXYZ(i, at.getX(i) + v[i * 3] * dt, at.getY(i) + v[i * 3 + 1] * dt, at.getZ(i) + v[i * 3 + 2] * dt);
      }
    }
    at.needsUpdate = true;
  }
}
