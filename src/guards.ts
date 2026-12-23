import * as THREE from 'three';
import { GUARDS, type GuardId } from './balance';
import { tween } from './tween';
import type { Zombie, Zombies } from './zombies';

/** Half the distance between the posts. A line works across the whole corridor all the same. */
const SPAN = 6.2;
const yellow = new THREE.MeshStandardMaterial({ color: 0xffc21f, roughness: 0.5 });
const dark = new THREE.MeshStandardMaterial({ color: 0x20262c, roughness: 0.6, metalness: 0.3 });

function stripes(x: number, y: number) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffc21f';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#15181c';
  for (const at of [-64, 0, 64]) {
    g.beginPath();
    g.moveTo(at, 64); g.lineTo(at + 32, 64); g.lineTo(at + 96, 0); g.lineTo(at + 64, 0);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(x, y);
  t.anisotropy = 8;
  return t;
}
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
  /** pose: 1 is armed, 0 is spent. */
  constructor(readonly id: GuardId, private pose: (k: number) => void) {
    this.root.position.z = GUARDS[id].line;
  }
  set(owned: boolean) {
    this.root.visible = this.armed = owned;
    this.pose(1);
  }
  arm() {
    if (!this.root.visible || this.armed) return;
    this.armed = true;
    void tween(0.5, this.pose);
  }
  spend() {
    this.armed = false;
    void tween(0.2, (k) => this.pose(1 - k));
  }
}

function curtain() {
  const beams = new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
  const guard = new Guard('curtain', (k) => { beams.opacity = 0.7 * k; });
  for (const s of [-1, 1]) {
    add(guard.root, new THREE.BoxGeometry(0.4, 3.6, 0.4), yellow, s * SPAN, 1.8);
    add(guard.root, new THREE.BoxGeometry(0.06, 3.1, 0.22), dark, s * (SPAN - 0.2), 1.8);
  }
  for (let y = 0.4; y < 3.4; y += 0.4) add(guard.root, new THREE.BoxGeometry(SPAN * 2 - 0.4, 0.045, 0.045), beams, 0, y);
  return guard;
}
/** Two booms that meet in the middle and are flung up when they strike. */
function bar() {
  const booms: THREE.Group[] = [];
  const guard = new Guard('bar', (k) => booms.forEach((b, i) => { b.rotation.z = (i ? -1 : 1) * (1 - k) * 1.05; }));
  const striped = new THREE.MeshStandardMaterial({ map: stripes(8, 0.5), roughness: 0.5 });
  for (const s of [-1, 1]) {
    add(guard.root, new THREE.BoxGeometry(0.6, 1.5, 0.6), dark, s * SPAN, 0.75);
    const boom = new THREE.Group();
    boom.position.set(s * SPAN, 1.35, 0);
    add(boom, new THREE.BoxGeometry(SPAN - 0.05, 0.32, 0.2), striped, (-s * SPAN) / 2, 0);
    guard.root.add(boom);
    booms.push(boom);
  }
  return guard;
}
function mat() {
  const live = new THREE.MeshBasicMaterial({ color: 0x3ad0ff });
  const on = new THREE.Color(0x3ad0ff), off = new THREE.Color(0x27333c);
  const guard = new Guard('mat', (k) => { live.color.lerpColors(off, on, k); });
  const w = SPAN * 2 - 3;
  add(guard.root, new THREE.BoxGeometry(w + 0.5, 0.05, 2.1), new THREE.MeshStandardMaterial({ map: stripes(12, 2.4), roughness: 0.8 }), 0, 0.03);
  add(guard.root, new THREE.BoxGeometry(w, 0.05, 1.6), live, 0, 0.05);
  add(guard.root, new THREE.BoxGeometry(w - 0.16, 0.05, 1.44), dark, 0, 0.07);
  return guard;
}

/** The safety devices in front of the robot, from the farthest to the nearest. */
export class Guards {
  readonly root = new THREE.Group();
  readonly all = [curtain(), bar(), mat()];
  constructor(private strike: (z: Zombie, id: GuardId) => void) {
    this.root.add(...this.all.map((g) => g.root));
  }
  reset(owned: (id: GuardId) => boolean) { for (const g of this.all) g.set(owned(g.id)); }
  arm() { for (const g of this.all) g.arm(); }
  /** Strikes the first zombie over each line that is still armed. */
  watch(zombies: Zombies) {
    for (const g of this.all) {
      const z = g.armed && zombies.walking.find((o) => o.position.z > g.root.position.z);
      if (!z) continue;
      g.spend();
      this.strike(z, g.id);
    }
  }
}
