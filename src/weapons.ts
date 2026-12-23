import * as THREE from 'three';
import { BOSS_HIT, CHILL, KILL_ALL, LASER, LITHO, XRAY } from './balance';
import { CEILING, HALF_WIDTH } from './fab';
import { tween } from './tween';
import { turn } from './suit';
import { bearing, type Cause, type Zombie, type Zombies } from './zombies';

const MUZZLE_Y = 3.4;
const housing = new THREE.MeshStandardMaterial({ color: 0xe9edf0, roughness: 0.35, metalness: 0.1 });
const dark = new THREE.MeshStandardMaterial({ color: 0x2b333b, roughness: 0.45, metalness: 0.5 });
const glow = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
});

/** Something that fires a burst and then reloads. */
class Weapon {
  readonly root = new THREE.Group();
  /** Upgrade level; 0 means not owned. */
  level = 0;
  /** Seconds until it can fire again, and seconds left of the current burst. */
  cool = 0;
  burst = 0;
  constructor(private reloads: number[]) { this.root.visible = false; }
  get reload() { return this.reloads[this.level]; }
  get ready() { return this.level > 0 && this.cool <= 0; }
  fire(burst: number) {
    this.burst = burst;
    this.cool = this.reload;
  }
  reset(level: number) {
    this.level = level;
    this.root.visible = level > 0;
    this.cool = this.burst = 0;
  }
}

/** Post-mounted head that turns toward its target. Everything on the head points along -Z. */
class Turret extends Weapon {
  readonly head = new THREE.Group();

  constructor(x: number, color: number, width: number, reloads: number[]) {
    super(reloads);
    this.root.position.set(x, 0, -2.6);
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, y: number, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(0, y, z);
      m.castShadow = true;
      parent.add(m);
    };
    add(this.root, new THREE.CylinderGeometry(0.5, 0.6, 0.15, 24), dark, 0.08);
    add(this.root, new THREE.CylinderGeometry(0.13, 0.16, MUZZLE_Y - 0.3, 20), housing, (MUZZLE_Y - 0.3) / 2);
    this.head.position.y = MUZZLE_Y;
    add(this.head, new THREE.BoxGeometry(width, 0.6, 1.1), housing, 0);
    add(this.head, new THREE.BoxGeometry(width * 0.8, 0.4, 0.3), dark, 0, -0.65);
    add(this.head, new THREE.BoxGeometry(width * 0.6, 0.14, 0.04), new THREE.MeshBasicMaterial({ color }), 0, -0.81);
    this.root.add(this.head);
  }
  set yaw(y: number) { this.head.rotation.y = -y; }
  get yaw() { return -this.head.rotation.y; }
  override reset(level: number) {
    super.reset(level);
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
    super(LITHO.reload);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, parent: THREE.Object3D = this.root) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.y = y;
      parent.add(m);
      return m;
    };
    add(new THREE.BoxGeometry(2.4, 0.5, 2.4), housing, 0.75);
    add(new THREE.CylinderGeometry(0.75, 0.5, 0.7, 28), dark, 0.3);
    add(new THREE.CylinderGeometry(0.52, 0.52, 0.08, 28), new THREE.MeshBasicMaterial({ color: 0xb58cff }), -0.07);
    // The exposure field on the floor, the faint light above it, and the slit that sweeps it.
    add(new THREE.PlaneGeometry(FIELD, FIELD).rotateX(-Math.PI / 2), glow(0x8a4dff, 0.35), 0.07 - HEAD_Y, this.light);
    add(new THREE.CylinderGeometry(0.4, FIELD / Math.SQRT2, HEAD_Y, 4, 1, true).rotateY(Math.PI / 4), glow(0x7a3dff, 0.13), -HEAD_Y / 2, this.light);
    const fan = new THREE.BufferGeometry();
    fan.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -FIELD / 2, -HEAD_Y, 0, FIELD / 2, -HEAD_Y, 0], 3));
    this.slit = add(fan, glow(0xd9c2ff, 0.9), 0, this.light);
    this.root.add(this.light);
    this.reset(0);
  }
  override reset(level: number) {
    super.reset(level);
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
  override reset(level: number) {
    super.reset(level);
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
  readonly laser = new Turret(-3.3, 0xff4a4a, 0.6, LASER.reload);
  readonly xray = new Turret(3.3, 0x7fe9ff, 1.1, XRAY.reload);
  readonly litho = new Scanner();
  readonly cryo = new Chiller();
  readonly killall = new Weapon(KILL_ALL.reload);
  private beam = new THREE.Group();
  private cone: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** What the laser still has to burn, the current one first, and seconds spent on that one. */
  private burning: Zombie[] = [];
  private dwell = 0;
  /** Shown while aiming: a marker over everyone the laser would take, and the floor the X-ray would cover. */
  private marks: THREE.Mesh[];
  private fan = new THREE.Mesh(new THREE.BufferGeometry(), glow(0x3fd0ff, 0.28));

  constructor(private zombies: Zombies, private hit: (z: Zombie, damage: number, cause: Cause) => void) {
    // Unit-length beam along -Z, stretched to whatever it reaches.
    for (const [r, color, o] of [[0.07, 0xffffff, 1], [0.2, 0xff3030, 0.65], [0.5, 0xff2020, 0.18]]) {
      this.beam.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5), glow(color, o)));
    }
    this.beam.visible = false;
    this.laser.head.add(this.beam);

    const geo = new THREE.ConeGeometry(XRAY.range, XRAY.range, 40, 12, true)
      .translate(0, -XRAY.range / 2, 0).rotateX(Math.PI / 2);
    // Fades with distance.
    const p = geo.attributes.position;
    const c: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const k = (1 + p.getZ(i) / XRAY.range) ** 2;
      c.push(0.25 * k, 0.85 * k, k);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    this.cone = new THREE.Mesh(geo, glow(0xffffff));
    this.cone.material.vertexColors = true;
    this.cone.visible = false;
    this.xray.head.add(this.cone);
    this.fan.position.y = 0.09 - MUZZLE_Y;
    this.xray.head.add(this.fan);

    const cone = new THREE.ConeGeometry(0.45, 0.8, 4).rotateX(Math.PI).translate(0, 0.4, 0);
    const red = new THREE.MeshBasicMaterial({ color: 0xff2a2a, fog: false, depthTest: false, transparent: true });
    this.marks = Array.from({ length: LASER.targets }, () => new THREE.Mesh(cone, red));
    this.root.add(this.laser.root, this.xray.root, this.litho.root, this.cryo.root, ...this.marks);
  }

  reset(laser = 0, xray = 0, litho = 0, cryo = 0, killall = 0) {
    this.laser.reset(laser);
    this.xray.reset(xray);
    this.litho.reset(litho);
    this.cryo.reset(cryo);
    this.killall.reset(killall);
    // The cone was made with a slope of 1.
    const half = XRAY.halfAngle[xray], spread = Math.tan(half);
    this.cone.scale.set(spread, spread, 1);
    this.fan.geometry.dispose();
    this.fan.geometry = new THREE.CircleGeometry(XRAY.range, 24, Math.PI / 2 - half, half * 2).rotateX(-Math.PI / 2);
    this.beam.visible = this.cone.visible = false;
    this.burning = [];
    this.hideAim();
  }

  /** Any zombie drops at once; a boss only loses some health. */
  private strike(z: Zombie, cause: 'laser' | 'xray' | 'litho') {
    this.hit(z, z.kind === 'boss' ? BOSS_HIT[cause] : Infinity, cause);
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
    const from = this.xray.root.position, half = XRAY.halfAngle[this.xray.level];
    this.xray.yaw = yaw;
    this.xray.fire(XRAY.burst);
    for (const z of [...this.zombies.walking]) {
      const d = z.position.distanceTo(from);
      // Half in the beam is in the beam.
      if (d < XRAY.range && Math.abs(turn(yaw, bearing(from, z.position))) < half + Math.atan(z.girth * 0.6 / d)) this.strike(z, 'xray');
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
    this.laser.burst = this.xray.burst = this.cryo.burst = 0;
  }

  update(dt: number) {
    for (const t of [this.laser, this.xray, this.litho, this.cryo, this.killall]) {
      if (t.burst > 0) t.burst = Math.max(0, t.burst - dt);
      else t.cool = Math.max(0, t.cool - dt);
    }
    this.cone.visible = this.xray.burst > 0;
    this.cone.material.opacity = (this.xray.burst / XRAY.burst) * 0.8;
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
