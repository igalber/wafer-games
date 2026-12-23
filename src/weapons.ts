import * as THREE from 'three';
import { LASER, LITHO, XRAY } from './balance';
import { CEILING } from './fab';
import { tween } from './tween';
import { bearing, type Cause, turn, type Zombie, type Zombies } from './zombies';

const MUZZLE_Y = 3.4, BEAM_HIT_R = 1;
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
  private shots = 0;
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
    this.target = null;
  }
  start() {
    this.shots = LITHO.shots[this.level];
    this.fire(this.shots * (LITHO.step + LITHO.scan));
    this.target = null;
  }
  run(dt: number, next: () => Zombie | null, expose: (z: Zombie) => void) {
    if (this.burst <= 0) {
      this.light.visible = false;
      return;
    }
    if (!this.target) {
      this.target = this.shots > 0 ? next() : null;
      if (!this.target) {
        this.burst = 0;
        return;
      }
      this.shots--;
      this.clock = 0;
      this.from.copy(this.root.position);
    }
    this.clock += dt;
    const { x, z } = this.target.position;
    const k = Math.min(1, this.clock / LITHO.step);
    this.root.position.set(THREE.MathUtils.lerp(this.from.x, x, k), HEAD_Y, THREE.MathUtils.lerp(this.from.z, z, k));
    const scan = (this.clock - LITHO.step) / LITHO.scan;
    this.light.visible = scan > 0;
    this.slit.rotation.x = (Math.min(1, scan) * 2 - 1) * Math.atan(FIELD / 2 / HEAD_Y);
    if (scan >= 1) {
      expose(this.target);
      this.target = null;
    }
  }
}

export class Weapons {
  readonly root = new THREE.Group();
  readonly laser = new Turret(-3.3, 0xff4a4a, 0.6, LASER.reload);
  readonly xray = new Turret(3.3, 0x7fe9ff, 1.1, XRAY.reload);
  readonly litho = new Scanner();
  /** Ground point the player is dragging the laser to; without one it picks the nearest zombie itself. */
  steer: THREE.Vector3 | null = null;
  private beam = new THREE.Group();
  private cone: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private burning: Zombie | null = null;
  private dwell = 0;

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
    this.root.add(this.laser.root, this.xray.root, this.litho.root);
  }

  reset(laser = 0, xray = 0, litho = 0) {
    this.laser.reset(laser);
    this.xray.reset(xray);
    this.litho.reset(litho);
    // The cone was made with a slope of 1.
    const spread = Math.tan(XRAY.halfAngle[xray]);
    this.cone.scale.set(spread, spread, 1);
    this.beam.visible = this.cone.visible = false;
    this.steer = this.burning = null;
  }

  private nearest() {
    let best: Zombie | null = null;
    for (const z of this.zombies.walking) if (z.exposed && (!best || z.distance < best.distance)) best = z;
    return best && best.distance < LASER.range ? best : null;
  }

  /** Returns false when it is not ready or there is nobody to shoot. */
  fireLaser() {
    const first = this.laser.ready && this.nearest();
    if (!first) return false;
    this.laser.fire(LASER.burst[this.laser.level]);
    this.laser.yaw = bearing(this.laser.root.position, first.position);
    this.steer = this.burning = null;
    return true;
  }

  /** Points itself where it catches the most zombies. */
  fireXray() {
    if (!this.xray.ready) return false;
    const from = this.xray.root.position, half = XRAY.halfAngle[this.xray.level];
    const near = this.zombies.walking.filter((z) => z.position.distanceTo(from) < XRAY.range);
    const caught = (yaw: number) => near.filter((z) => Math.abs(turn(yaw, bearing(from, z.position))) < half);
    let yaw = 0, most: Zombie[] = [];
    for (const z of near) for (const off of [0, -half * 0.95, half * 0.95]) {
      const y = bearing(from, z.position) + off, hits = caught(y);
      if (hits.length > most.length) { yaw = y; most = hits; }
    }
    if (!most.length) return false;
    this.xray.yaw = yaw;
    this.xray.fire(XRAY.burst);
    for (const z of most) this.hit(z, 3, 'xray');
    return true;
  }

  fireLitho() {
    if (!this.litho.ready || !this.nearest()) return false;
    this.litho.start();
    return true;
  }
  /** Ends any burst at once. */
  cease() {
    for (const w of [this.laser, this.xray, this.litho]) w.burst = 0;
  }

  update(dt: number) {
    for (const t of [this.laser, this.xray, this.litho]) {
      if (t.burst > 0) t.burst = Math.max(0, t.burst - dt);
      else t.cool = Math.max(0, t.cool - dt);
    }
    this.cone.visible = this.xray.burst > 0;
    this.cone.material.opacity = (this.xray.burst / XRAY.burst) * 0.8;
    this.beam.visible = this.laser.burst > 0;
    if (this.beam.visible) this.burn(dt);
    this.litho.run(dt, () => this.nearest(), (z) => { if (this.zombies.walking.includes(z)) this.hit(z, 3, 'litho'); });
  }

  private burn(dt: number) {
    const from = this.laser.root.position;
    const target = this.steer ?? this.nearest()?.position;
    if (target) {
      const d = turn(this.laser.yaw, bearing(from, target));
      this.laser.yaw += THREE.MathUtils.clamp(d, -5 * dt, 5 * dt);
    }
    const dx = Math.sin(this.laser.yaw), dz = -Math.cos(this.laser.yaw);
    let first: Zombie | null = null, reach = LASER.range;
    for (const z of this.zombies.walking) {
      const x = z.position.x - from.x, y = z.position.z - from.z;
      const along = x * dx + y * dz;
      if (z.exposed && along > 0 && along < reach && Math.abs(x * dz - y * dx) < BEAM_HIT_R) { first = z; reach = along; }
    }
    const w = 0.8 + Math.random() * 0.4;
    this.beam.scale.set(w, w, reach);
    this.dwell = first && first === this.burning ? this.dwell + dt : 0;
    this.burning = first;
    if (first && this.dwell >= LASER.dwell) {
      this.burning = null;
      this.hit(first, 1, 'laser');
    }
  }
}

type Burst = { ball: number; core: number; ring: number };
export const FIRE: Burst = { ball: 0xffa030, core: 0xfff2c0, ring: 0xffc247 };
export const COLD: Burst = { ball: 0x3aa8ff, core: 0xe0f7ff, ring: 0x8fdcff };
/** Ball and floor ring of an explosive or cryo wafer. */
export function explode(parent: THREE.Object3D, at: THREE.Vector3, radius: number, colors: Burst) {
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), glow(colors.ball));
  const core = new THREE.Mesh(ball.geometry, glow(colors.core));
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 56).rotateX(-Math.PI / 2), glow(colors.ring));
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
