import * as THREE from 'three';
import { HALF_WIDTH } from './fab';
import { camera } from './stage';
import { DARK, inkOf, LIGHT, steps, YELLOW } from './toon';
import { mixedLot, WAFER_R } from './wafer';

/* What is left of a carrier that has landed: its FOUP bursts, the wafers spill, the wheels roll away. All of it
   is moved by `update`, not by tweens, so that `clear` leaves nothing behind. */

const GRAVITY = 24;
/** Seconds that the pieces lie around, the last of them shrinking away. */
const LIE = 2.3, SHRINK = 0.35;
/** The most of each kind: enough for two wrecks. */
const WRECKS = 2;
const STAR = 0.3, RING = 0.55;

type Kind = 'panel' | 'bar' | 'wheel' | 'wafer' | 'dust' | 'spark';
type Piece = { p: THREE.Vector3; v: THREE.Vector3; turn: THREE.Euler; spin: THREE.Vector3; size: number; age: number; life: number; color: THREE.Color };

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const ink = inkOf(0.045);

/** One kind of piece, in one instanced mesh, or two with the outline. */
class Pile {
  pieces: Piece[] = [];
  readonly meshes: THREE.InstancedMesh[];

  constructor(readonly each: number, geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], outlined: boolean) {
    this.meshes = [new THREE.InstancedMesh(geometry, material, each * WRECKS)];
    this.meshes[0].setColorAt(0, new THREE.Color(0xffffff));
    if (outlined) this.meshes.push(new THREE.InstancedMesh(geometry, ink, each * WRECKS));
    for (const m of this.meshes) {
      m.frustumCulled = false;
      m.count = 0;
    }
  }
}

const solid = () => new THREE.MeshToonMaterial({ gradientMap: steps });

/** A comic burst of this many points. */
function star(points: number, color: number) {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / points) * Math.PI, r = i % 2 ? 0.5 : i % 4 ? 0.82 : 1;
    shape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthWrite: false, transparent: true }));
}

export class Wreck {
  readonly root = new THREE.Group();
  private piles: Record<Kind, Pile>;
  private burst = [star(14, 0xff7a1f), star(10, 0xfff2c0)];
  private ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, depthWrite: false }));
  /** Seconds since the last landing. */
  private since = Infinity;

  constructor() {
    const wafer = mixedLot()[0];
    this.piles = {
      panel: new Pile(6, new THREE.BoxGeometry(1.4, 1.2, 0.1), solid(), true),
      bar: new Pile(10, new THREE.BoxGeometry(1.3, 0.14, 0.14), solid(), true),
      wheel: new Pile(4, new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14).rotateX(Math.PI / 2), solid(), true),
      wafer: new Pile(13, wafer.geometry, wafer.material, false),
      dust: new Pile(14, new THREE.IcosahedronGeometry(0.55, 1), solid(), true),
      spark: new Pile(26, new THREE.BoxGeometry(0.5, 0.07, 0.07), new THREE.MeshBasicMaterial(), false),
    };
    this.burst[1].position.z = 0.02;
    this.burst[1].scale.setScalar(0.55);
    this.burst[0].add(this.burst[1]);
    this.root.add(...Object.values(this.piles).flatMap((p) => p.meshes), this.burst[0], this.ring);
    this.clear();
  }
  /** How many pieces are still around. */
  get count() { return Object.values(this.piles).reduce((n, p) => n + p.pieces.length, 0); }

  clear() {
    for (const p of Object.values(this.piles)) p.pieces = [];
    this.since = Infinity;
    this.update(0);
  }

  /** A carrier of this colour has hit the floor at (x, z). */
  smash(x: number, z: number, color: THREE.Color) {
    this.since = 0;
    this.burst[0].position.set(x, 1.6, z + 0.8);
    this.ring.position.set(x, 0.08, z);
    const add = (kind: Kind, n: number, make: (a: number, i: number) => Partial<Piece> & { v: THREE.Vector3 }) => {
      const pile = this.piles[kind];
      for (let i = 0; i < n; i++) {
        const a = ((i + Math.random()) / n) * Math.PI * 2;
        pile.pieces.push({
          p: new THREE.Vector3(x + Math.cos(a) * 0.6, rnd(0.4, 1.6), z + Math.sin(a) * 0.6),
          turn: new THREE.Euler(rnd(0, 6), rnd(0, 6), rnd(0, 6)), spin: new THREE.Vector3(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)),
          size: 1, age: 0, life: LIE + SHRINK - rnd(0, 0.3), color, ...make(a, i),
        });
      }
      pile.pieces.splice(0, Math.max(0, pile.pieces.length - pile.each * WRECKS));
    };
    const out = (a: number, speed: number, up: number) => new THREE.Vector3(Math.cos(a) * speed, up, Math.sin(a) * speed);
    const light = new THREE.Color(LIGHT), dark = new THREE.Color(DARK), yellow = new THREE.Color(YELLOW);
    const white = new THREE.Color(0xffffff), grey = new THREE.Color(0xd9d2c4);
    add('panel', 6, (a, i) => ({ v: out(a, rnd(3, 7), rnd(6, 11)), color: i % 3 === 2 ? light : color }));
    add('bar', 10, (a, i) => ({ v: out(a, rnd(4, 10), rnd(5, 12)), color: i % 2 ? yellow : dark }));
    add('wheel', 4, (_, i) => {
      // Two to each side, upright, rolling.
      const way = i < 2 ? -1 : 1, v = new THREE.Vector3(way * rnd(4, 7), rnd(2, 5), (i % 2 ? 1 : -1) * rnd(0.5, 2.5));
      return { v, turn: new THREE.Euler(0, Math.atan2(-v.z, v.x), 0), spin: new THREE.Vector3(0, 0, -Math.hypot(v.x, v.z) / 0.34), color: dark };
    });
    add('wafer', 13, (a) => ({
      v: out(a, rnd(2, 8), rnd(7, 15)), turn: new THREE.Euler(rnd(-0.6, 0.6), rnd(0, 6), rnd(-0.6, 0.6)),
      spin: new THREE.Vector3(rnd(-7, 7), rnd(-4, 4), rnd(-7, 7)), size: rnd(0.7, 1.05), color: white,
    }));
    add('dust', 14, (a) => ({ v: out(a, rnd(9, 14), rnd(0.3, 2)), size: rnd(0.4, 0.9), life: rnd(0.5, 0.95), color: grey }));
    add('spark', 26, (a, i) => ({ v: out(a, rnd(8, 17), rnd(3, 13)), life: rnd(0.35, 0.8), color: i % 2 ? yellow : white }));
    this.update(0);
  }

  update(dt: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), size = new THREE.Vector3();
    for (const [kind, pile] of Object.entries(this.piles) as [Kind, Pile][]) {
      pile.pieces = pile.pieces.filter((b) => (b.age += dt) < b.life);
      pile.pieces.forEach((b, i) => {
        this.move(kind, b, dt);
        let s = b.size * Math.min(1, (b.life - b.age) / SHRINK);
        if (kind === 'dust') s = b.size * Math.sin(Math.PI * Math.min(1, b.age / b.life) ** 0.5) * 1.3;
        m.compose(b.p, q.setFromEuler(b.turn), size.setScalar(Math.max(0.001, s)));
        for (const mesh of pile.meshes) mesh.setMatrixAt(i, m);
        pile.meshes[0].setColorAt(i, b.color);
      });
      for (const mesh of pile.meshes) {
        mesh.count = pile.pieces.length;
        mesh.instanceMatrix.needsUpdate = true;
      }
      pile.meshes[0].instanceColor!.needsUpdate = true;
    }

    this.since += dt;
    const [big, small] = this.burst, flash = this.since / STAR, wave = this.since / RING;
    big.visible = flash < 1;
    if (big.visible) {
      big.scale.setScalar(1 + 4.2 * Math.min(1, flash * 3));
      big.quaternion.copy(camera.quaternion);
      big.material.opacity = small.material.opacity = Math.min(1, (1 - flash) * 2.5);
    }
    this.ring.visible = wave < 1;
    if (this.ring.visible) {
      this.ring.scale.setScalar(1 + 8 * (1 - (1 - wave) ** 3));
      this.ring.material.opacity = 1 - wave;
    }
  }

  private move(kind: Kind, b: Piece, dt: number) {
    if (kind === 'dust') {
      b.p.addScaledVector(b.v, dt);
      b.v.multiplyScalar(Math.exp(-4.5 * dt));
      return;
    }
    const rest = kind === 'wheel' ? 0.34 : kind === 'wafer' ? 0.04 + (b.size * WAFER_R) / 40 : 0.07;
    b.v.y -= GRAVITY * dt;
    b.p.addScaledVector(b.v, dt);
    b.p.x = THREE.MathUtils.clamp(b.p.x, -HALF_WIDTH + 0.5, HALF_WIDTH - 0.5);
    if (b.p.y <= rest) {
      b.p.y = rest;
      const bounce = b.v.y < -3;
      b.v.y = bounce ? -b.v.y * 0.35 : 0;
      // A wheel rolls on; the others slide to a stop and lie flat.
      const drag = Math.exp(-(kind === 'wheel' ? 0.8 : 7) * dt);
      b.v.x *= drag;
      b.v.z *= drag;
      if (kind === 'wheel') b.spin.z = -Math.hypot(b.v.x, b.v.z) / 0.34;
      else {
        const settle = 1 - Math.exp(-14 * dt), flat = kind === 'panel' ? Math.PI / 2 : 0;
        b.turn.x += (flat - b.turn.x) * settle;
        b.turn.z += -b.turn.z * settle;
        b.spin.multiplyScalar(Math.exp(-12 * dt));
      }
    }
    if (kind === 'spark') {
      b.turn.set(0, Math.atan2(-b.v.z, b.v.x), Math.atan2(b.v.y, Math.hypot(b.v.x, b.v.z)));
      return;
    }
    // A wheel turns about its own axle, which lies along its Z.
    b.turn.x += b.spin.x * dt * (kind === 'wheel' ? 0 : 1);
    b.turn.y += b.spin.y * dt * (kind === 'wheel' ? 0 : 1);
    b.turn.z += b.spin.z * dt;
  }
}
