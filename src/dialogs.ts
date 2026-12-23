import * as THREE from 'three';
import { sfx } from './audio';
import { damp } from './tween';
import { WAFER_R } from './wafer';

/* The targets of Practice: WinForms error messages that drift around the corridor. */

type Icon = 'stop' | 'warning';
export const MESSAGES: { text: string; icon: Icon; buttons: string[] }[] = [
  { text: 'Database Error', icon: 'stop', buttons: ['Abort', 'Retry', 'Ignore'] },
  { text: 'Alignment Failed', icon: 'warning', buttons: ['Retry', 'Cancel'] },
  { text: 'Host Error', icon: 'stop', buttons: ['OK'] },
  { text: 'unhandled exception', icon: 'stop', buttons: ['Details', 'Continue', 'Quit'] },
  { text: 'unknown error', icon: 'warning', buttons: ['OK'] },
  { text: 'error not exists', icon: 'stop', buttons: ['OK', 'Cancel'] },
];

const PX_W = 768, PX_H = 400;
const FONT = 'Tahoma, "Segoe UI", Verdana, sans-serif';

/** Bevelled like every control of the time: light from the top left. */
function bevel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, t = 4) {
  g.fillStyle = '#404040';
  g.fillRect(x, y, w, h);
  g.fillStyle = '#ffffff';
  g.fillRect(x, y, w - t, h - t);
  g.fillStyle = '#d4d0c8';
  g.fillRect(x + t, y + t, w - 2 * t, h - 2 * t);
}
function paint({ text, icon, buttons }: (typeof MESSAGES)[number]) {
  const c = document.createElement('canvas');
  c.width = PX_W;
  c.height = PX_H;
  const g = c.getContext('2d')!;
  bevel(g, 0, 0, PX_W, PX_H, 6);
  const bar = g.createLinearGradient(0, 0, PX_W, 0);
  bar.addColorStop(0, '#0a246a');
  bar.addColorStop(1, '#a6caf0');
  g.fillStyle = bar;
  g.fillRect(10, 10, PX_W - 20, 66);
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.font = `bold 38px ${FONT}`;
  g.fillText('EquipmentControl.exe', 24, 45);
  bevel(g, PX_W - 70, 18, 52, 50);
  g.lineCap = 'round';
  const cross = (x: number, y: number, r: number, width: number, color: string) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x - r, y - r); g.lineTo(x + r, y + r);
    g.moveTo(x + r, y - r); g.lineTo(x - r, y + r);
    g.stroke();
  };
  cross(PX_W - 44, 43, 11, 6, '#000000');

  const x = 92, y = 182;
  if (icon === 'stop') {
    g.fillStyle = '#e01818';
    g.beginPath(); g.arc(x, y, 58, 0, 7); g.fill();
    cross(x, y, 23, 15, '#ffffff');
  } else {
    g.fillStyle = '#ffd800';
    g.strokeStyle = '#000000';
    g.lineWidth = 6;
    g.lineJoin = 'round';
    g.beginPath(); g.moveTo(x, y - 58); g.lineTo(x + 64, y + 52); g.lineTo(x - 64, y + 52); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#000000';
    g.fillRect(x - 7, y - 24, 14, 42);
    g.fillRect(x - 7, y + 27, 14, 14);
  }
  g.fillStyle = '#000000';
  g.font = `66px ${FONT}`;
  g.fillText(text, 176, y + 2, PX_W - 200);

  const w = 190, gap = 24;
  g.font = `38px ${FONT}`;
  g.textAlign = 'center';
  buttons.forEach((name, i) => {
    const left = (PX_W - buttons.length * w - (buttons.length - 1) * gap) / 2 + i * (w + gap);
    bevel(g, left, 296, w, 70);
    g.fillStyle = '#000000';
    g.fillText(name, left + w / 2, 332);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Where a message drifts: the first is closest. Farther ones are bigger, to stay readable, and higher, to show above the others. */
const LANES = [{ z: -15, y: 2.1, width: 6.4 }, { z: -27, y: 2.8, width: 7.4 }, { z: -41, y: 3.3, width: 8.4 }];
/** Sideways reach, bobbing, reach along the corridor, and speed. */
const DRIFTS = [
  { x: 1, y: 0, z: 0, speed: 0.75 },
  { x: 0.9, y: 0.45, z: 0, speed: 0.7 },
  { x: 0.75, y: 0.2, z: 3.5, speed: 0.8 },
  { x: 0.5, y: 0.3, z: 0, speed: 1.25 },
];
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const DEPTH = 0.25;
/** Half the width of the corridor that the messages use. */
const REACH = 9.3;

const box = new THREE.BoxGeometry(1, PX_H / PX_W, 1);
const edge = new THREE.MeshStandardMaterial({ color: 0xd4d0c8, roughness: 0.6 });
/** Painted once and shared; front is the fifth face of a box. */
let looks: THREE.Material[][] | undefined;
const looksOf = () => looks ??= MESSAGES.map((m) => {
  const front = new THREE.MeshBasicMaterial({ map: paint(m), toneMapped: false });
  return [edge, edge, edge, edge, front, edge];
});

export class Dialog {
  readonly mesh: THREE.Mesh;
  /** Closed ones fall over and are then removed. */
  closed = false;
  gone = false;
  /** Seconds it has been open. */
  age = 0;
  private drift = pick(DRIFTS);
  private phase = Math.random() * Math.PI * 2;
  private size = 0;
  private v = new THREE.Vector3();
  private spin = new THREE.Vector3();

  constructor(readonly lane: number, readonly look: number) {
    this.mesh = new THREE.Mesh(box, looksOf()[look]);
    this.mesh.castShadow = true;
    this.mesh.scale.setScalar(0.01);
    this.place(this.phase, this.mesh.position);
  }
  private get width() { return LANES[this.lane].width; }
  private place(phase: number, to: THREE.Vector3) {
    const { x, y, z } = this.drift, { z: far, y: height, width } = LANES[this.lane];
    return to.set(Math.sin(phase) * x * (REACH - width / 2), height + Math.sin(phase * 2.3) * y, far + Math.sin(phase * 1.4) * z);
  }
  /** Where it will be after this many seconds. */
  ahead(time: number, pace: number) {
    return this.place(this.phase + time * pace * this.drift.speed, new THREE.Vector3());
  }
  /** Whether a wafer that moved from `a` to `b` went through it. */
  struck(a: THREE.Vector3, b: THREE.Vector3) {
    const p = this.mesh.position;
    if (this.closed || a.z < p.z - DEPTH || b.z > p.z + DEPTH) return false;
    return Math.abs(b.x - p.x) < this.width / 2 + WAFER_R * 0.8 && Math.abs(b.y - p.y) < (this.width * PX_H) / PX_W / 2;
  }
  /** Knocks it over, away from the wafer. */
  close(at: THREE.Vector3, v: THREE.Vector3) {
    this.closed = true;
    const side = (at.x - this.mesh.position.x) / this.width;
    this.v.set(v.x * 0.3 - side * 8, 6, v.z * 0.3);
    this.spin.set(-3 - Math.random() * 3, side * 12, side * 5);
  }
  /** pace: how fast it drifts. */
  update(dt: number, pace: number) {
    const { position: p, rotation: r } = this.mesh;
    if (!this.closed) {
      this.age += dt;
      this.phase += dt * pace * this.drift.speed;
      this.size = damp(this.size, 1, 12, dt);
      this.mesh.scale.set(this.width * this.size, this.width * this.size, DEPTH);
      this.place(this.phase, p);
      return;
    }
    this.v.y -= 16 * dt;
    p.addScaledVector(this.v, dt);
    r.x += this.spin.x * dt;
    r.y += this.spin.y * dt;
    r.z += this.spin.z * dt;
    this.gone = p.y < -5; // Sinks through the floor, out of sight.
  }
}

/** Keeps one message in every lane. */
export class Dialogs {
  readonly root = new THREE.Group();
  private list: Dialog[] = [];
  /** Seconds until each lane gets its next message. */
  private due = [0, 0, 0];

  get open() { return this.list.filter((d) => !d.closed); }
  clear() {
    this.root.clear();
    this.list = [];
    this.due = [0.6, 1.2, 1.8];
  }
  update(dt: number, pace: number) {
    for (const d of this.list) {
      d.update(dt, pace);
      if (d.gone) d.mesh.removeFromParent();
    }
    this.list = this.list.filter((d) => !d.gone);
    const open = this.open;
    LANES.forEach((_, lane) => {
      if (open.some((d) => d.lane === lane)) return;
      this.due[lane] -= dt;
      if (this.due[lane] > 0) return;
      // Never the same message twice at a time.
      const d = new Dialog(lane, pick(MESSAGES.map((_, i) => i).filter((i) => !open.some((o) => o.look === i))));
      this.due[lane] = 0.9;
      open.push(d);
      this.list.push(d);
      this.root.add(d.mesh);
      sfx.error();
    });
  }
}
