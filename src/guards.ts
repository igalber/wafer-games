import * as THREE from 'three';
import { GUARDS, type GuardId, IONIZER } from './balance';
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

const IONS = 220, TOP = CEILING - 0.6;
/** A white bar with a row of needles, and the glowing line on the floor under it. */
function ionizerModel() {
  const w = HALF_WIDTH;
  const k = new Kit(true).box([-w, w], [TOP + 0.05, TOP + 0.55], [-0.35, 0.35], WHITE, { bevel: 0.05 })
    .box([-w + 0.2, w - 0.2], [TOP - 0.04, TOP + 0.06], [-0.2, 0.2], VIOLET, { glow: 1, ink: false })
    .box([-w, w], [0.01, 0.04], [-0.25, 0.25], VIOLET, { glow: 1, ink: false })
    .face(0.356, [-w + 2.2, w - 2.2], [TOP + 0.24, TOP + 0.36], VIOLET, { glow: 1 });
  for (let x = -w + 0.7; x < w; x += 0.78) k.add(new THREE.ConeGeometry(0.1, 0.42, 6).rotateX(Math.PI).translate(x, TOP - 0.22, 0), COPPER, { ink: true });
  for (const s of [-1, 1]) {
    k.face(0.356, s > 0 ? [w - 2, w - 0.1] : [-w + 0.1, -w + 2], [TOP + 0.12, TOP + 0.48], YELLOW).add(slashes(1.8, 0.36, 5).translate(s * (w - 1.05), TOP + 0.3, 0.362), BLACK);
    k.box([s * 5 - 0.5, s * 5 + 0.5], [TOP + 0.02, CEILING], [-0.42, 0.42], STEEL, { bevel: 0.04 }).face(0.426, [s * 5 - 0.32, s * 5 + 0.32], [TOP + 0.16, TOP + 0.44], DARK)
      .face(0.432, [s * 5 - 0.24, s * 5 - 0.08], [TOP + 0.24, TOP + 0.36], GREEN, { glow: 1 }).face(0.432, [s * 5 + 0.02, s * 5 + 0.24], [TOP + 0.27, TOP + 0.33], LIGHT);
  }
  return k.build();
}
/** A bar of needles under the ceiling that rains ions across the corridor. It never runs out. */
export class Ionizer {
  readonly root = new THREE.Group();
  private ions: THREE.Points;
  constructor() {
    this.root.position.z = IONIZER.line;
    const haze = new THREE.MeshBasicMaterial({ color: 0x8a5cff, transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.root.add(solid(ionizerModel(), false));
    add(this.root, new THREE.PlaneGeometry(HALF_WIDTH * 2, TOP), haze, 0, TOP / 2);
    const at = Array.from({ length: IONS }, () => [(Math.random() * 2 - 1) * HALF_WIDTH, Math.random() * TOP, (Math.random() - 0.5) * 1.4]).flat();
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    this.ions = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xd9c2ff, size: 0.28, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.root.add(this.ions);
  }
  reset(owned: boolean) { this.root.visible = owned; }
  /** Slows whoever has passed. Returns whether anyone just did. */
  update(dt: number, zombies: Zombies) {
    if (!this.root.visible) return false;
    const p = this.ions.geometry.attributes.position;
    for (let i = 0; i < IONS; i++) p.setY(i, (p.getY(i) - (3 + (i % 5)) * dt + TOP) % TOP);
    p.needsUpdate = true;
    let any = false;
    for (const z of zombies.walking) {
      if (z.ionized || z.way || z.position.z < IONIZER.line) continue;
      z.ionized = any = true;
    }
    return any;
  }
}
