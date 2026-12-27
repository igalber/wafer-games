import * as THREE from 'three';
import { BOSS_HIT, CHILL, EMO, LASER, LITHO, LOCK, SHOTS, type StockId, type SupplyId, type TrackId, XRAY } from './balance';
import { CEILING, HALF_WIDTH } from './fab';
import { tween } from './tween';
import { turn } from './suit';
import { AMBER, BLACK, COPPER, DARK, GREEN, GREY, Kit, LIGHT, RED, slashes, solid, STEEL, VIOLET, WHITE, YELLOW } from './toon';
import { bearing, type Cause, type Zombie, type Zombies } from './zombies';

const MUZZLE_Y = 3.4;
const glow = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
});

/** Something that fires a burst and then reloads: for some seconds, or until some waves later. Some also use up what is in the storeroom. */
class Weapon {
  readonly root = new THREE.Group();
  /** Upgrade level; 0 means not owned. */
  level = 0;
  /** Seconds until it can fire again, and seconds left of the current burst. */
  cool = 0;
  burst = 0;
  /** How often it can still be used in this run, and waves until it can be used again. */
  shots = Infinity;
  rest = 0;
  /** Seconds that the last burst was to take. */
  span = 1;
  private waves = 0;
  /** Seconds that stand in for a wave where there are none, or 0. */
  private turn = 0;
  constructor(private reloads: number[] = []) { this.root.visible = false; }
  get reload() { return this.reloads[this.level] ?? this.waves * this.turn; }
  get ready() { return this.level > 0 && this.cool <= 0 && this.rest <= 0 && this.shots > 0; }
  /** How far it has reloaded, from 0 to 1. */
  get charge() {
    if (this.shots <= 0) return 0;
    return this.waves && !this.turn ? 1 - this.rest / this.waves : this.reload ? 1 - this.cool / this.reload : 1;
  }
  fire(burst: number) {
    this.burst = this.span = burst;
    this.cool = this.reload;
    this.rest = this.turn ? 0 : this.waves;
    this.shots--;
  }
  /** shots: how often it can be used in a run. waves: how many it then takes to be ready again. turn: seconds for each of them in a run without waves. */
  reset(level: number, shots = Infinity, waves = 0, turn = 0) {
    this.level = level;
    this.shots = shots;
    this.waves = waves;
    this.turn = turn;
    this.root.visible = level > 0;
    this.cool = this.burst = this.rest = 0;
  }
}

/* ---------- Models. The turrets point along -Z, so the player mostly sees their backs and tops ---------- */

const CYAN = 0x7fe9ff;
/** Where the cradle of the head turns on the post. */
const NECK = -0.5;
function postModel(color: number) {
  const k = new Kit(true)
    .lathe([[0.62, 0], [0.62, 0.12], [0.54, 0.18], [0, 0.18]], DARK)
    .lathe([[0.4, 0.18], [0.4, 0.4], [0.3, 0.56], [0.17, 0.62], [0.17, MUZZLE_Y + NECK - 0.16]], WHITE, {}, 16)
    .lathe([[0.41, 0.26], [0.41, 0.36]], color, { glow: 1, ink: false })
    .lathe([[0.17, MUZZLE_Y + NECK - 0.2], [0.28, MUZZLE_Y + NECK - 0.12], [0.28, MUZZLE_Y + NECK], [0, MUZZLE_Y + NECK]], STEEL, {}, 14);
  for (let i = 0; i < 6; i++) k.drum(0.055, [0.18, 0.22], Math.sin(i * 1.047) * 0.5, Math.cos(i * 1.047) * 0.5, LIGHT, { ink: false }, 6);
  // Control box with a screen, and the cable that feeds it.
  k.box([-0.24, 0.24], [1.35, 1.95], [0.1, 0.34], LIGHT, { bevel: 0.03 })
    .face(0.345, [-0.17, 0.17], [1.62, 1.87], BLACK).face(0.35, [-0.12, 0.02], [1.7, 1.75], color, { glow: 1 }).face(0.35, [-0.12, 0.1], [1.78, 1.81], color, { glow: 1 })
    .face(0.345, [-0.15, -0.07], [1.45, 1.53], GREEN, { glow: 1.4 }).face(0.345, [0, 0.16], [1.45, 1.53], YELLOW);
  const cable = new THREE.CatmullRomCurve3([[0.1, 1.36, 0.24], [0.16, 1.05, 0.42], [0.1, 0.7, 0.4], [0.05, 0.42, 0.3]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return k.add(new THREE.TubeGeometry(cable, 8, 0.045, 5), BLACK).build();
}
/** Cradle that holds a head of the given half width from both sides. */
function cradle(half: number) {
  const k = new Kit(true).box([-half - 0.14, half + 0.14], [NECK, NECK + 0.12], [-0.16, 0.16], DARK);
  for (const s of [-1, 1]) {
    const x = s * (half + 0.09);
    k.box([x - 0.05, x + 0.05], [NECK + 0.1, 0.14], [-0.16, 0.16], DARK).round(0.11, [x - 0.08, x + 0.08], 0, 0, YELLOW, {}, 10);
  }
  return k;
}
/** Sign on the back: a disc or triangle in yellow with a black edge. */
const sign = (k: Kit, r: number, y: number, z: number, around: number) => k
  .add(new THREE.CircleGeometry(r * 1.2, around, around === 3 ? Math.PI / 2 : 0).translate(0, y, z), BLACK)
  .add(new THREE.CircleGeometry(r, around, around === 3 ? Math.PI / 2 : 0).translate(0, y, z + 0.006), YELLOW);
/** Facing -Z. */
const lens = (r: number, z: number, around = 16) => new THREE.CircleGeometry(r, around).rotateY(Math.PI).translate(0, 0, z);

function laserModel() {
  const k = cradle(0.34)
    .box([-0.34, 0.34], [-0.28, 0.28], [-0.42, 0.6], WHITE, { bevel: 0.05 })
    // Barrel with cooling rings, and the lens.
    .pipe(0.2, 0, 0, [-0.92, -0.4], STEEL, {}, 14).pipe(0.27, 0, 0, [-1.08, -0.88], DARK, {}, 14).add(lens(0.19, -1.09), RED, { glow: 1 });
  for (const z of [-0.8, -0.68, -0.56]) k.pipe(0.245, 0, 0, [z - 0.03, z + 0.03], COPPER, { ink: false }, 14);
  // Cooling fins on top, red stripes along the sides, and a sight.
  for (const x of [-0.2, -0.1, 0, 0.1, 0.2]) k.box([x - 0.025, x + 0.025], [0.27, 0.4], [-0.05, 0.5], DARK, { ink: false });
  k.flanks(0.346, [-0.06, 0.04], [-0.34, 0.52], RED, { glow: 1 }).pipe(0.075, 0, 0.38, [-0.36, -0.1], DARK, {}, 8);
  k.face(0.606, [-0.26, 0.26], [-0.21, 0.21], DARK);
  return sign(k, 0.16, -0.05, 0.612, 3).add(new THREE.CircleGeometry(0.045, 8).translate(0, -0.05, 0.624), RED, { glow: 1 }).build();
}
function xrayModel() {
  const k = cradle(0.6)
    .box([-0.6, 0.6], [-0.32, 0.32], [-0.3, 0.6], WHITE, { bevel: 0.06 })
    // Horn that widens toward the zombies, with a glowing window.
    .add(new THREE.CylinderGeometry(0.72, 0.42, 0.6, 4).rotateY(Math.PI / 4).rotateX(-Math.PI / 2).scale(1.15, 0.75, 1).translate(0, 0, -0.58), STEEL, { ink: true })
    .add(new THREE.PlaneGeometry(0.95, 0.6).rotateY(Math.PI).translate(0, 0, -0.89), CYAN, { glow: 1 })
    // The tube lies across the top, between two caps.
    .add(new THREE.CylinderGeometry(0.17, 0.17, 0.7, 12).rotateZ(Math.PI / 2).translate(0, 0.42, 0.12), CYAN, { glow: 1, ink: true });
  for (const s of [-1, 1]) k.add(new THREE.CylinderGeometry(0.23, 0.23, 0.18, 12).rotateZ(Math.PI / 2).translate(s * 0.4, 0.42, 0.12), DARK, { ink: true });
  k.flanks(0.606, [-0.05, 0.05], [-0.2, 0.5], CYAN, { glow: 1 });
  sign(k, 0.23, 0, 0.606, 20);
  for (let i = 0; i < 3; i++) k.add(new THREE.RingGeometry(0.065, 0.19, 6, 1, Math.PI / 6 + (i * Math.PI * 2) / 3, Math.PI / 3).translate(0, 0, 0.618), BLACK);
  k.add(new THREE.CircleGeometry(0.04, 8).translate(0, 0, 0.618), BLACK);
  for (const s of [-1, 1]) k.face(0.606, [s * 0.43 - 0.06, s * 0.43 + 0.06], [0.08, 0.16], s > 0 ? GREEN : AMBER, { glow: s > 0 ? 1 : 1.6 }).face(0.606, [s * 0.43 - 0.08, s * 0.43 + 0.08], [-0.18, -0.12], GREY).face(0.606, [s * 0.43 - 0.08, s * 0.43 + 0.08], [-0.08, -0.02], GREY);
  return k.build();
}
/** Hangs with the lens near the origin, and looks at the player with a big eye like the scanners along the corridor. */
function scannerModel() {
  const k = new Kit(true)
    .box([-1.35, 1.35], [0.4, 0.98], [-1.15, 1.15], WHITE, { bevel: 0.07 })
    .box([-0.9, 0.9], [0.96, 1.1], [-0.9, 0.9], DARK)
    // Lens barrel, from the lens up.
    .lathe([[0.55, -0.12], [0.6, -0.12], [0.6, 0.02], [0.72, 0.05], [0.72, 0.2], [0.88, 0.24], [0.88, 0.42]], DARK, {}, 22)
    .lathe([[0.735, 0.09], [0.735, 0.16]], VIOLET, { glow: 1, ink: false }, 22)
    .add(new THREE.CircleGeometry(0.56, 22).rotateX(Math.PI / 2).translate(0, -0.1, 0), VIOLET, { glow: 1 })
    .add(new THREE.CircleGeometry(0.14, 10).rotateX(Math.PI / 2).translate(0.2, -0.105, 0.2), 0xffffff, { glow: 1 })
    .face(1.156, [-1.24, 1.24], [0.45, 0.56], YELLOW).add(slashes(2.4, 0.11, 12).translate(0, 0.505, 1.162), BLACK);
  // Motors at the sides that carry it along.
  for (const s of [-1, 1]) {
    k.box([s * 1.5 - 0.2, s * 1.5 + 0.2], [0.55, 1.08], [-0.55, 0.55], STEEL, { bevel: 0.04 })
      .face(0.556, [s * 1.5 - 0.09, s * 1.5 + 0.09], [0.72, 0.86], s > 0 ? GREEN : AMBER, { glow: s > 0 ? 1 : 1.5 })
      .face(1.156, [s * 0.92 - 0.24, s * 0.92 + 0.24], [0.64, 0.88], BLACK).face(1.162, [s * 0.92 - 0.19, s * 0.92 + 0.12], [0.73, 0.79], VIOLET, { glow: 1 });
  }
  const eye = (r: number, z: number, color: number, look = {}) => k.add(new THREE.CylinderGeometry(r, r, 0.1, 20).rotateX(Math.PI / 2).translate(0, 0.76, z), color, look);
  eye(0.36, 1.18, DARK, { ink: true });
  eye(0.28, 1.2, LIGHT);
  eye(0.23, 1.21, BLACK);
  eye(0.14, 1.22, VIOLET, { glow: 1 });
  return k.add(new THREE.CircleGeometry(0.05, 8).translate(0.08, 0.86, 1.28), 0xffffff, { glow: 1 }).build();
}

/** Post-mounted head that turns toward its target. Everything on the head points along -Z. */
class Turret extends Weapon {
  readonly head = new THREE.Group();

  constructor(x: number, color: number, model: ReturnType<Kit['build']>, reloads: number[]) {
    super(reloads);
    this.root.position.set(x, 0, -2.6);
    this.head.position.y = MUZZLE_Y;
    this.head.add(solid(model));
    this.root.add(solid(postModel(color)), this.head);
  }
  set yaw(y: number) { this.head.rotation.y = -y; }
  get yaw() { return -this.head.rotation.y; }
  override reset(level: number, shots?: number) {
    super.reset(level, shots);
    this.yaw = 0;
  }
}

const HEAD_Y = CEILING - 1.1, FIELD = 4.4;
/** Lithography scanner: a projection head under the ceiling that steps to a zombie, scans a slit of light over it, and steps on. */
class Scanner extends Weapon {
  private light = new THREE.Group();
  private slit: THREE.Mesh;
  private target: Zombie | null = null;
  private clock = 0;
  /** Everyone still to be exposed, and seconds for each. */
  private queue: Zombie[] = [];
  private each = 1;
  private from = new THREE.Vector3();

  constructor() {
    super();
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.y = y;
      this.light.add(m);
      return m;
    };
    this.root.add(solid(scannerModel(), false));
    // The exposure field on the floor, the faint light above it, and the slit that sweeps it.
    add(new THREE.PlaneGeometry(FIELD, FIELD).rotateX(-Math.PI / 2), glow(0x8a4dff, 0.35), 0.07 - HEAD_Y);
    add(new THREE.CylinderGeometry(0.4, FIELD / Math.SQRT2, HEAD_Y, 4, 1, true).rotateY(Math.PI / 4), glow(0x7a3dff, 0.13), -HEAD_Y / 2);
    const fan = new THREE.BufferGeometry();
    fan.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -FIELD / 2, -HEAD_Y, 0, FIELD / 2, -HEAD_Y, 0], 3));
    this.slit = add(fan, glow(0xd9c2ff, 0.9), 0);
    this.root.add(this.light);
    this.reset(0);
  }
  override reset(level: number, shots?: number, waves?: number, turn?: number) {
    super.reset(level, shots, waves, turn);
    this.root.position.set(0, HEAD_Y, -16);
    this.light.visible = false;
    this.stop();
  }
  start(zombies: Zombie[]) {
    this.queue = [...zombies];
    this.each = Math.min(LITHO.each[this.level], LITHO.most[this.level] / zombies.length);
    this.target = null;
    this.fire(zombies.length * this.each);
  }
  stop() {
    this.queue = [];
    this.target = null;
    this.burst = 0;
  }
  run(dt: number, standing: Zombie[], expose: (z: Zombie) => void) {
    // Others may drop some of them meanwhile.
    if (this.target && !standing.includes(this.target)) this.target = null;
    if (!this.target) {
      this.queue = this.queue.filter((z) => standing.includes(z)).sort((a, b) => a.distance - b.distance);
      this.target = this.queue.shift() ?? null;
      if (!this.target) {
        this.burst = 0;
        this.light.visible = false;
        return;
      }
      this.clock = 0;
      this.from.copy(this.root.position);
    }
    this.clock += dt;
    this.burst = (this.queue.length + 1) * this.each;
    const { x, z } = this.target.position;
    const step = this.each * 0.37;
    const k = Math.min(1, this.clock / step);
    this.root.position.set(THREE.MathUtils.lerp(this.from.x, x, k), HEAD_Y, THREE.MathUtils.lerp(this.from.z, z, k));
    const scan = (this.clock - step) / (this.each - step);
    this.light.visible = scan > 0;
    this.slit.rotation.x = (Math.min(1, scan) * 2 - 1) * Math.atan(FIELD / 2 / HEAD_Y);
    if (scan >= 1) {
      expose(this.target);
      this.target = null;
    }
  }
}

const COLD_END = 110;
/** Chills the corridor: a wall of cold rolls down it, and frost stays on the floor while the zombies are slowed. */
class Chiller extends Weapon {
  private frost: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private wall: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  constructor() {
    super(CHILL.reload);
    this.frost = new THREE.Mesh(new THREE.PlaneGeometry(HALF_WIDTH * 2, COLD_END).rotateX(-Math.PI / 2).translate(0, 0.03, -COLD_END / 2), glow(0x3aa8ff, 0));
    this.wall = new THREE.Mesh(new THREE.BoxGeometry(HALF_WIDTH * 2, 7, 5).translate(0, 3.5, 0), glow(0x8fdcff, 0));
    this.root.add(this.frost, this.wall);
    this.show();
  }
  get time() { return CHILL.time[this.level]; }
  override reset(level: number, shots?: number) {
    super.reset(level, shots);
    this.show();
  }
  show() {
    const left = this.burst, gone = this.time - left;
    this.frost.visible = left > 0;
    this.frost.material.opacity = 0.3 * Math.min(1, gone * 2, left);
    this.wall.visible = left > 0 && gone < 1.2;
    this.wall.position.z = (-COLD_END * gone) / 1.2;
    this.wall.material.opacity = 0.35 * (1 - gone / 1.2);
  }
}

export class Weapons {
  readonly root = new THREE.Group();
  readonly laser = new Turret(-3.3, RED, laserModel(), LASER.reload);
  readonly xray = new Turret(3.3, CYAN, xrayModel(), XRAY.reload);
  readonly litho = new Scanner();
  readonly cryo = new Chiller();
  readonly emo = new Weapon();
  readonly lock = new Weapon();
  readonly killall = new Weapon();
  private beam = new THREE.Group();
  private ray: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** Health that the X-ray takes from a boss. */
  private spot = XRAY.boss[0];
  /** What the laser still has to burn, the current one first, and seconds spent on that one. */
  private burning: Zombie[] = [];
  private dwell = 0;
  /** Shown while aiming: a marker over everyone the laser would take, and the floor the X-ray would cover. */
  private marks: THREE.Mesh[];
  private fan = new THREE.Mesh(new THREE.PlaneGeometry(2, XRAY.range).rotateX(-Math.PI / 2).translate(0, 0, -XRAY.range / 2), glow(0x3fd0ff, 0.28));

  constructor(private zombies: Zombies, private hit: (z: Zombie, damage: number, cause: Cause) => void) {
    // Unit-length beam along -Z, stretched to whatever it reaches.
    for (const [r, color, o] of [[0.07, 0xffffff, 1], [0.2, 0xff3030, 0.65], [0.5, 0xff2020, 0.18]]) {
      this.beam.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5), glow(color, o)));
    }
    this.beam.visible = false;
    this.laser.head.add(this.beam);

    // A straight beam of radius 1, as wide all the way.
    const geo = new THREE.CylinderGeometry(1, 1, XRAY.range, 40, 12, true).rotateX(-Math.PI / 2).translate(0, 0, -XRAY.range / 2);
    // Fades with distance.
    const p = geo.attributes.position;
    const c: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const k = (1 + p.getZ(i) / XRAY.range) ** 1.4;
      c.push(0.25 * k, 0.85 * k, k);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    this.ray = new THREE.Mesh(geo, glow(0xffffff));
    this.ray.material.vertexColors = true;
    this.ray.visible = false;
    this.xray.head.add(this.ray);
    this.fan.position.y = 0.09 - MUZZLE_Y;
    this.xray.head.add(this.fan);

    const cone = new THREE.ConeGeometry(0.45, 0.8, 4).rotateX(Math.PI).translate(0, 0.4, 0);
    const red = new THREE.MeshBasicMaterial({ color: 0xff2a2a, fog: false, depthTest: false, transparent: true });
    this.marks = Array.from({ length: LASER.targets }, () => new THREE.Mesh(cone, red));
    this.root.add(this.laser.root, this.xray.root, this.litho.root, this.cryo.root, ...this.marks);
  }

  /** level: of an upgrade, 0 without it. stock: how many of the supplies there are. turn: as in `Weapon`. */
  reset(level: (track: TrackId) => number, stock: (id: StockId) => number, turn = 0) {
    const shots = (id: SupplyId) => stock(id) * SHOTS[id];
    this.laser.reset(level('laser'), shots('laser'));
    this.xray.reset(level('xray'), shots('xray'));
    this.cryo.reset(level('cryo'), shots('cryo'));
    this.litho.reset(level('litho'), Infinity, LITHO.waves[level('stage')], turn);
    this.emo.reset(level('emo'), Infinity, EMO.waves[level('standby')], turn);
    this.lock.reset(level('lock'), Infinity, LOCK.waves[level('relock')], turn);
    this.killall.reset(level('killall'), 1);
    this.spot = XRAY.boss[level('spot')];
    const half = XRAY.half[this.xray.level];
    this.ray.scale.set(half, Math.min(half, 3), 1);
    this.fan.scale.x = half;
    this.beam.visible = this.ray.visible = false;
    this.burning = [];
    this.hideAim();
  }

  /** A new wave: those that reload by waves are one nearer. */
  nextWave() { for (const w of [this.litho, this.emo, this.lock]) w.rest = Math.max(0, w.rest - 1); }

  /** Any zombie drops at once; a boss only loses some health. */
  private strike(z: Zombie, cause: 'laser' | 'xray' | 'litho') {
    this.hit(z, z.kind === 'boss' ? (cause === 'xray' ? this.spot : BOSS_HIT[cause]) : Infinity, cause);
  }

  /** The zombie aimed at and the ones nearest to it. */
  laserTargets(aimed: Zombie) {
    return this.zombies.walking.filter((z) => z.exposed && z.distance < LASER.range)
      .sort((a, b) => a.position.distanceTo(aimed.position) - b.position.distanceTo(aimed.position))
      .slice(0, LASER.targets);
  }
  showLaser(targets: Zombie[]) {
    this.marks.forEach((m, i) => {
      m.visible = i < targets.length;
      if (!m.visible) return;
      const { position: { x, z }, kind, distance } = targets[i];
      m.position.set(x, kind === 'boss' ? 11 : 5.8, z);
      m.scale.setScalar(1 + distance / 40); // Still seen far away.
    });
  }
  showXray(yaw: number) {
    this.xray.yaw = yaw;
    this.fan.visible = true;
  }
  hideAim() {
    this.fan.visible = false;
    for (const m of this.marks) m.visible = false;
  }

  /** These return false when they are not ready or there is nobody to shoot. */
  fireLaser(targets: Zombie[]) {
    if (!this.laser.ready || !targets.length) return false;
    this.burning = [...targets];
    this.dwell = 0;
    this.laser.fire(targets.length * LASER.dwell);
    return true;
  }
  /** Fires where it is aimed, whether or not anyone is there. */
  fireXray(yaw: number) {
    if (!this.xray.ready) return false;
    const from = this.xray.root.position, half = XRAY.half[this.xray.level];
    this.xray.yaw = yaw;
    this.xray.fire(XRAY.burst);
    for (const z of [...this.zombies.walking]) {
      const d = z.position.distanceTo(from), off = turn(yaw, bearing(from, z.position));
      // Half in the beam is in the beam.
      if (d < XRAY.range && Math.cos(off) > 0 && Math.abs(Math.sin(off)) * d < half + z.girth * 0.6) this.strike(z, 'xray');
    }
    return true;
  }
  /** Goes for everyone who is in the fab by now, but not for those who come later. */
  fireLitho() {
    if (!this.litho.ready || !this.zombies.walking.length) return false;
    this.litho.start(this.zombies.walking);
    return true;
  }
  fireCryo() {
    if (!this.cryo.ready || !this.zombies.walking.length) return false;
    this.cryo.fire(this.cryo.time);
    for (const z of this.zombies.walking) z.chill = this.cryo.time;
    return true;
  }
  /** Everyone who is in the fab by now stands still, a boss too. Those who come later walk on. */
  fireEmo() {
    if (!this.emo.ready || !this.zombies.walking.length) return false;
    this.emo.fire(EMO.time[this.emo.level]);
    for (const z of this.zombies.walking) z.halt = this.emo.burst;
    return true;
  }
  fireLock() {
    if (!this.lock.ready) return false;
    this.lock.fire(LOCK.time[this.lock.level]);
    return true;
  }
  /** Everyone in the fab, a boss included. */
  fireKillAll() {
    if (!this.killall.ready || !this.zombies.walking.length) return false;
    this.killall.fire(0);
    for (const z of [...this.zombies.walking]) this.hit(z, Infinity, 'killall');
    return true;
  }
  /** Ends any burst at once. */
  cease() {
    this.burning = [];
    this.litho.stop();
    this.laser.burst = this.xray.burst = this.cryo.burst = this.emo.burst = this.lock.burst = 0;
  }

  update(dt: number) {
    for (const t of [this.laser, this.xray, this.litho, this.cryo, this.emo, this.lock, this.killall]) {
      if (t.burst > 0) t.burst = Math.max(0, t.burst - dt);
      else t.cool = Math.max(0, t.cool - dt);
    }
    this.ray.visible = this.xray.burst > 0;
    this.ray.material.opacity = (this.xray.burst / XRAY.burst) * 0.8;
    this.burn(dt);
    this.litho.run(dt, this.zombies.walking, (z) => this.strike(z, 'litho'));
    this.cryo.show();
  }

  private burn(dt: number) {
    // Others may drop some of them meanwhile.
    const first = this.burning[0];
    this.burning = this.burning.filter((z) => this.zombies.walking.includes(z));
    const z = this.burning[0];
    this.beam.visible = !!z;
    this.laser.burst = this.burning.length * LASER.dwell;
    if (!z) return;
    this.dwell = z === first ? this.dwell + dt : 0;
    const from = this.laser.root.position;
    this.laser.yaw = bearing(from, z.position);
    const w = 0.8 + Math.random() * 0.4;
    this.beam.scale.set(w, w, Math.hypot(z.position.x - from.x, z.position.z - from.z));
    if (this.dwell < LASER.dwell) return;
    this.burning.shift();
    this.dwell = 0;
    this.strike(z, 'laser');
  }
}

/** Ball and floor ring of an explosion. */
export function explode(parent: THREE.Object3D, at: THREE.Vector3, radius: number) {
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), glow(0xffa030));
  const core = new THREE.Mesh(ball.geometry, glow(0xfff2c0));
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 56).rotateX(-Math.PI / 2), glow(0xffc247));
  ball.position.copy(at);
  core.position.copy(at);
  ring.position.set(at.x, 0.06, at.z);
  const all = [ball, core, ring];
  parent.add(...all);
  void tween(0.7, (k) => {
    ball.scale.setScalar(0.4 + radius * 0.6 * k);
    core.scale.setScalar(0.3 + radius * 0.35 * k);
    ring.scale.setScalar(0.4 + radius * k);
    ball.material.opacity = 0.7 * (1 - k);
    core.material.opacity = (1 - k) ** 2;
    ring.material.opacity = 1 - k;
  }, (k) => 1 - (1 - k) ** 3).then(() => {
    for (const m of all) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
  });
}
