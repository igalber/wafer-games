import * as THREE from 'three';
import { LASER, XRAY } from './balance';
import { tween } from './tween';
import { bearing, type Cause, turn, type Zombie, type Zombies } from './zombies';

const MUZZLE_Y = 3.4, BEAM_HIT_R = 1;
const housing = new THREE.MeshStandardMaterial({ color: 0xe9edf0, roughness: 0.35, metalness: 0.1 });
const dark = new THREE.MeshStandardMaterial({ color: 0x2b333b, roughness: 0.45, metalness: 0.5 });
const glow = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
});

/** Post-mounted head that turns toward its target. Everything on the head points along -Z. */
class Turret {
  readonly root = new THREE.Group();
  readonly head = new THREE.Group();
  /** Seconds until it can fire again, and seconds left of the current burst. */
  cool = 0;
  burst = 0;

  constructor(x: number, color: number, width: number, readonly reload: number) {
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
    this.root.visible = false;
  }
  get owned() { return this.root.visible; }
  get ready() { return this.owned && this.cool <= 0; }
  set yaw(y: number) { this.head.rotation.y = -y; }
  get yaw() { return -this.head.rotation.y; }
  reset() {
    this.root.visible = false;
    this.cool = this.burst = this.yaw = 0;
  }
}

export class Weapons {
  readonly root = new THREE.Group();
  readonly laser = new Turret(-3.3, 0xff4a4a, 0.6, LASER.reload);
  readonly xray = new Turret(3.3, 0x7fe9ff, 1.1, XRAY.reload);
  /** Ground point the player is dragging the laser to; without one it picks the nearest zombie itself. */
  steer: THREE.Vector3 | null = null;
  private beam = new THREE.Group();
  private cone: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private burning: Zombie | null = null;
  private dwell = 0;

  constructor(private zombies: Zombies, private kill: (z: Zombie, cause: Cause) => void) {
    // Unit-length beam along -Z, stretched to whatever it reaches.
    for (const [r, color, o] of [[0.07, 0xffffff, 1], [0.2, 0xff3030, 0.65], [0.5, 0xff2020, 0.18]]) {
      this.beam.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5), glow(color, o)));
    }
    this.beam.visible = false;
    this.laser.head.add(this.beam);

    const geo = new THREE.ConeGeometry(Math.tan(XRAY.halfAngle) * XRAY.range, XRAY.range, 40, 12, true)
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
    this.root.add(this.laser.root, this.xray.root);
  }

  reset() {
    this.laser.reset();
    this.xray.reset();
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
    this.laser.burst = LASER.burst;
    this.laser.cool = this.laser.reload;
    this.laser.yaw = bearing(this.laser.root.position, first.position);
    this.steer = this.burning = null;
    return true;
  }

  /** Points itself where it catches the most zombies. */
  fireXray() {
    if (!this.xray.ready) return false;
    const from = this.xray.root.position;
    const near = this.zombies.walking.filter((z) => z.position.distanceTo(from) < XRAY.range);
    const caught = (yaw: number) => near.filter((z) => Math.abs(turn(yaw, bearing(from, z.position))) < XRAY.halfAngle);
    let yaw = 0, most: Zombie[] = [];
    for (const z of near) for (const off of [0, -XRAY.halfAngle * 0.95, XRAY.halfAngle * 0.95]) {
      const y = bearing(from, z.position) + off, hits = caught(y);
      if (hits.length > most.length) { yaw = y; most = hits; }
    }
    if (!most.length) return false;
    this.xray.yaw = yaw;
    this.xray.burst = XRAY.burst;
    this.xray.cool = this.xray.reload;
    for (const z of most) this.kill(z, 'xray');
    return true;
  }

  update(dt: number) {
    for (const t of [this.laser, this.xray]) {
      if (t.burst > 0) t.burst = Math.max(0, t.burst - dt);
      else t.cool = Math.max(0, t.cool - dt);
    }
    this.cone.visible = this.xray.burst > 0;
    this.cone.material.opacity = (this.xray.burst / XRAY.burst) * 0.8;
    this.beam.visible = this.laser.burst > 0;
    if (this.beam.visible) this.burn(dt);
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
      this.kill(first, 'laser');
    }
  }
}

/** Fireball and floor ring of a golden wafer. */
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
