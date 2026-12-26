import * as THREE from 'three';

export const WAFER_R = 0.75;
const THICK = 0.014;
const SIZE = 1024;
type Pt = [number, number];
type Design = { name: string; die: DieFn; w: number; h: number; hue: number };
type DieFn = (g: CanvasRenderingContext2D, w: number, h: number, hue: number) => void;

const hsl = (h: number, s: number, l: number, a = 1) => `hsl(${h} ${s}% ${l}% / ${a})`;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/* ---------- Die artwork. Each design is drawn once, then stepped over the wafer. ---------- */

const logic: DieFn = (g, w, h, hue) => {
  const split = (x: number, y: number, a: number, b: number, n: number) => {
    if (n === 0 || a < 12 || b < 12) {
      const l = rnd(25, 65);
      g.fillStyle = hsl(hue + rnd(-45, 45), 60, l);
      g.fillRect(x + 1, y + 1, a - 2, b - 2);
      g.fillStyle = hsl(hue + 20, 70, l + 18, 0.6);
      for (let i = 3; i < b - 3; i += 4) g.fillRect(x + 3, y + i, a - 6, 1);
      return;
    }
    const k = rnd(0.35, 0.65);
    if (a > b) { split(x, y, a * k, b, n - 1); split(x + a * k, y, a * (1 - k), b, n - 1); }
    else { split(x, y, a, b * k, n - 1); split(x, y + b * k, a, b * (1 - k), n - 1); }
  };
  split(3, 3, w - 6, h - 6, 4);
};
const dram: DieFn = (g, w, h, hue) => {
  for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) {
    const x = 4 + i * (w / 2 - 1), y = 4 + j * (h / 4 - 1), a = w / 2 - 7, b = h / 4 - 6;
    g.fillStyle = hsl(hue + j * 14, 65, 48);
    g.fillRect(x, y, a, b);
    g.fillStyle = hsl(hue + 30, 80, 75, 0.55);
    for (let k = 2; k < a; k += 4) g.fillRect(x + k, y, 1.5, b);
  }
};
const nand: DieFn = (g, w, h, hue) => {
  for (let y = 4; y < h - 12; y += 6) {
    g.fillStyle = hsl(hue + (y / h) * 90, 75, 52);
    g.fillRect(4, y, w - 8, 4);
  }
  g.fillStyle = hsl(45, 80, 65);
  for (let x = 6; x < w - 6; x += 7) g.fillRect(x, h - 9, 4, 5);
};
const sensor: DieFn = (g, w, h, hue) => {
  const gr = g.createLinearGradient(0, 0, w, h);
  gr.addColorStop(0, hsl(hue, 85, 55));
  gr.addColorStop(0.5, hsl(hue + 70, 80, 45));
  gr.addColorStop(1, hsl(hue + 150, 85, 55));
  g.fillStyle = gr;
  g.fillRect(12, 12, w - 24, h - 24);
  g.fillStyle = hsl(45, 80, 65);
  for (let x = 6; x < w - 8; x += 8) { g.fillRect(x, 4, 4, 4); g.fillRect(x, h - 8, 4, 4); }
};
const mems: DieFn = (g, w, h, hue) => {
  g.translate(w / 2, h / 2);
  const r = Math.min(w, h) / 2 - 5;
  g.strokeStyle = hsl(hue, 70, 68);
  g.lineWidth = 2;
  for (let k = 0.3; k <= 1; k += 0.23) { g.beginPath(); g.arc(0, 0, r * k, 0, 7); g.stroke(); }
  g.strokeStyle = hsl(hue + 60, 80, 60);
  for (let i = 0; i < 24; i++) {
    g.rotate(Math.PI / 12);
    g.beginPath(); g.moveTo(r * 0.55, 0); g.lineTo(r * 0.95, 0); g.stroke();
  }
};
const rf: DieFn = (g, w, h, hue) => {
  for (const [cx, cy, s] of [[0.32, 0.32, 0.25], [0.7, 0.68, 0.25], [0.75, 0.25, 0.15], [0.25, 0.75, 0.15]]) {
    g.strokeStyle = hsl(hue + s * 200, 85, 64);
    g.lineWidth = 2;
    g.beginPath();
    let r = Math.min(w, h) * s, x = w * cx - r, y = h * cy - r;
    g.moveTo(x, y);
    for (let i = 0; r > 2; i++) {
      const d = [[1, 0], [0, 1], [-1, 0], [0, -1]][i % 4];
      x += d[0] * r * 2; y += d[1] * r * 2;
      g.lineTo(x, y);
      if (i % 2) r -= 3;
    }
    g.stroke();
  }
};
const photonics: DieFn = (g, w, h, hue) => {
  g.lineWidth = 1.6;
  for (let i = 0; i < 7; i++) {
    g.strokeStyle = hsl(hue + i * 22, 90, 65);
    g.beginPath();
    g.moveTo(3, 8 + i * 5);
    g.bezierCurveTo(w * 0.6, 8 + i * 5, w * 0.35, h - 40 + i * 5, w - 3, h - 40 + i * 5);
    g.stroke();
  }
  for (const [x, y] of [[0.76, 0.24], [0.24, 0.78]]) for (let r = 4; r < w * 0.18; r += 4) {
    g.strokeStyle = hsl(hue + 180 + r * 5, 85, 65);
    g.beginPath(); g.arc(x * w, y * h, r, 0, 7); g.stroke();
  }
};
const microled: DieFn = (g, w, h, hue) => {
  for (let y = 6, j = 0; y < h - 4; y += 9, j++) for (let x = 6, i = 0; x < w - 4; x += 9, i++) {
    g.fillStyle = hsl(hue + ((i + j) % 3) * 120, 90, 60);
    g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill();
  }
};

const DESIGNS: Design[] = [
  { name: 'Logic SoC', die: logic, w: 84, h: 96, hue: 205 },
  { name: 'DRAM', die: dram, w: 64, h: 92, hue: 285 },
  { name: '3D NAND', die: nand, w: 100, h: 72, hue: 150 },
  { name: 'Image sensor', die: sensor, w: 116, h: 88, hue: 320 },
  { name: 'MEMS gyro', die: mems, w: 72, h: 72, hue: 35 },
  { name: 'RF front end', die: rf, w: 88, h: 88, hue: 15 },
  { name: 'Silicon photonics', die: photonics, w: 104, h: 104, hue: 175 },
  { name: 'Micro LED', die: microled, w: 76, h: 76, hue: 240 },
];

/** band: width of the bare ring around the dies, as a share of the radius. */
function paint(d: Design, hue: number, band = 0) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  const mid = SIZE / 2;
  const film = g.createRadialGradient(mid * 0.8, mid * 0.7, 40, mid, mid, mid);
  film.addColorStop(0, hsl(hue + 25, 45, 38));
  film.addColorStop(0.6, hsl(hue, 50, 26));
  film.addColorStop(1, hsl(hue - 40, 55, 32));
  g.fillStyle = film;
  g.fillRect(0, 0, SIZE, SIZE);

  const die = document.createElement('canvas');
  die.width = d.w; die.height = d.h;
  const dg = die.getContext('2d')!;
  dg.fillStyle = hsl(hue - 15, 50, 18);
  dg.fillRect(0, 0, d.w, d.h);
  d.die(dg, d.w, d.h, hue);

  // Step and repeat; only dies that fit fully inside the edge exclusion are printed.
  const pw = d.w + 5, ph = d.h + 5, rMax = mid * (1 - band) - 16;
  const nx = Math.ceil(mid / pw), ny = Math.ceil(mid / ph);
  for (let i = -nx; i < nx; i++) for (let j = -ny; j < ny; j++) {
    const x = i * pw, y = j * ph;
    const far = Math.hypot(Math.max(Math.abs(x), Math.abs(x + pw)), Math.max(Math.abs(y), Math.abs(y + ph)));
    if (far < rMax) g.drawImage(die, mid + x + 2.5, mid + y + 2.5);
  }
  if (band) { // The thick rim that is left when only the middle is ground thin, with its inner edge.
    g.strokeStyle = hsl(hue, 30, 78);
    g.lineWidth = mid * band;
    g.beginPath(); g.arc(mid, mid, mid * (1 - band / 2), 0, 7); g.stroke();
    g.strokeStyle = hsl(hue, 60, 16);
    g.lineWidth = 12;
    g.beginPath(); g.arc(mid, mid, mid * (1 - band), 0, 7); g.stroke();
  }
  g.strokeStyle = hsl(hue, 25, 70);
  g.lineWidth = 7;
  g.beginPath(); g.arc(mid, mid, mid - 5, 0, 7); g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/* ---------- Material: thin film plus a diffraction grating, like real patterned silicon ---------- */

function patternedMaterial(map: THREE.Texture) {
  const m = new THREE.MeshPhysicalMaterial({
    map, metalness: 0.75, roughness: 0.24, envMapIntensity: 0.9,
    iridescence: 0.7, iridescenceIOR: 1.8, iridescenceThicknessMinimum: 250, iridescenceThicknessMaximum: 250,
  });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGT; varying vec3 vGB; varying vec3 vGP;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        mat4 at = modelMatrix;
        #ifdef USE_INSTANCING
          at = at * instanceMatrix; // Those that spill out of a wreck.
        #endif
        vGT = normalize(mat3(at) * vec3(1., 0., 0.));
        vGB = normalize(mat3(at) * vec3(0., 0., 1.));
        vGP = (at * vec4(position, 1.)).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGT; varying vec3 vGB; varying vec3 vGP;
        vec3 spectrum(float nm) {
          float x = (nm - 400.) / 300.;
          vec3 y = 4. * (vec3(x) - vec3(.75, .5, .25));
          return max(vec3(0.), 1. - y * y);
        }
        vec3 grating(vec3 H, vec3 a, vec3 b, float d) {
          float u = abs(dot(H, a)) * d, w = dot(H, b);
          vec3 c = vec3(0.);
          for (int n = 1; n <= 4; n++) c += spectrum(u / float(n)) / float(n);
          return c * exp(-w * w * 4.);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 V = normalize(cameraPosition - vGP);
          vec3 H1 = normalize(vec3(.25, 1., -.7)) + V, H2 = normalize(vec3(-.6, 1., -.2)) + V;
          float lum = dot(diffuseColor.rgb, vec3(.33));
          float d = 1500. + 1500. * lum;
          vec3 c = grating(H1, vGT, vGB, d) + grating(H1, vGB, vGT, d);
          c += .7 * (grating(H2, vGT, vGB, d) + grating(H2, vGB, vGT, d));
          totalEmissiveRadiance += c * (.16 + 1.1 * lum);
        }`);
  };
  m.customProgramCacheKey = () => 'patterned-wafer';
  return m;
}
const silicon = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.9, roughness: 0.35 });

/** Flat prism from an outline in the XZ plane. UVs always map to the full wafer, so shards keep their artwork. */
function prism(poly: Pt[], cx = 0, cz = 0) {
  const pos: number[] = [], uv: number[] = [];
  const v = (x: number, y: number, z: number) => {
    pos.push(x - cx, y, z - cz);
    uv.push(x / (2 * WAFER_R) + 0.5, 0.5 - z / (2 * WAFER_R));
  };
  const n = poly.length, t = THICK / 2;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    v(cx, t, cz); v(b[0], t, b[1]); v(a[0], t, a[1]);
  }
  const top = pos.length / 3;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    v(cx, -t, cz); v(a[0], -t, a[1]); v(b[0], -t, b[1]);
    v(a[0], t, a[1]); v(b[0], t, b[1]); v(a[0], -t, a[1]);
    v(b[0], t, b[1]); v(b[0], -t, b[1]); v(a[0], -t, a[1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.addGroup(0, top, 0);
  g.addGroup(top, pos.length / 3 - top, 1);
  g.computeVertexNormals();
  return g;
}
const rim = (n: number, notch: boolean): Pt[] => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2;
  const r = WAFER_R * (notch && i === n / 4 ? 0.955 : 1);
  return [Math.cos(a) * r, Math.sin(a) * r];
});
const waferGeo = prism(rim(128, true));

/** Artwork is painted once per session and shared: lots arrive in the middle of a fight, so they must be cheap. */
const parts = new Map<Design, THREE.Material[]>();
const shift = rnd(-25, 25);
function partsOf(d: Design) {
  let p = parts.get(d);
  if (!p) parts.set(d, p = [patternedMaterial(paint(d, d.hue + shift)), silicon]);
  return p;
}
export const SPECIAL_KINDS = ['explosive', 'ricochet', 'sic', 'taiko'] as const;
export type SpecialKind = (typeof SPECIAL_KINDS)[number];
/** glow is strong enough to tell the kinds apart at the flat angle they are seen from. */
const SPECIALS: Record<SpecialKind, { label: string; die: DieFn; hue: number; color: number; glow: number; band?: number }> = {
  explosive: { label: 'GaN wafer: it blows up, so throw it at a crowd', die: mems, hue: 45, color: 0xffd76a, glow: 0xc07800 },
  ricochet: { label: 'AlTiC wafer: bounces to two more', die: photonics, hue: 315, color: 0xff9ae0, glow: 0xb0208a },
  sic: { label: 'Silicon carbide wafer: cuts through a whole line', die: nand, hue: 130, color: 0xa8ffb0, glow: 0x138a3a },
  taiko: { label: 'TAIKO wafer: swipe a curve, and it flies one', die: sensor, hue: 195, color: 0x9fe9ff, glow: 0x0b7fa8, band: 0.2 },
};
const specialParts = new Map<SpecialKind, THREE.Material[]>();
function partsOfSpecial(kind: SpecialKind) {
  let p = specialParts.get(kind);
  if (!p) {
    const { die, hue, color, glow, band } = SPECIALS[kind];
    const face = patternedMaterial(paint({ name: '', die, w: 72, h: 72, hue }, hue, band));
    face.color.set(color);
    face.emissive.set(glow);
    face.iridescence = 0;
    p = [face, new THREE.MeshStandardMaterial({ color, metalness: 0.6, roughness: 0.25, emissive: glow })];
    specialParts.set(kind, p);
  }
  return p;
}

/** Carbon fiber calibration wafer: a 2x2 twill weave with alignment marks, and no dies. */
function paintDummy() {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  const mid = SIZE / 2, tow = 64;
  for (let i = 0; i < SIZE / tow; i++) for (let j = 0; j < SIZE / tow; j++) {
    const x = i * tow, y = j * tow, warp = (i + j) % 4 < 2;
    // Each tow is brightest along its middle, where it bulges out of the weave.
    const sheen = warp ? g.createLinearGradient(x, 0, x + tow, 0) : g.createLinearGradient(0, y, 0, y + tow);
    const l = warp ? 30 : 10;
    sheen.addColorStop(0, hsl(210, 8, l * 0.45));
    sheen.addColorStop(0.5, hsl(210, 8, l));
    sheen.addColorStop(1, hsl(210, 8, l * 0.45));
    g.fillStyle = sheen;
    g.fillRect(x, y, tow, tow);
  }
  const ring = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); };
  const cross = (x: number, y: number, r: number) => {
    g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.moveTo(x, y - r); g.lineTo(x, y + r); g.stroke();
  };
  g.strokeStyle = '#f2f6f8';
  g.lineWidth = 7;
  ring(mid, mid, mid * 0.3);
  ring(mid, mid, mid * 0.62);
  cross(mid, mid, mid * 0.75);
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    ring(mid + x * mid * 0.54, mid + y * mid * 0.54, 34);
    cross(mid + x * mid * 0.54, mid + y * mid * 0.54, 50);
  }
  g.strokeStyle = '#ffc247';
  g.lineWidth = 22;
  ring(mid, mid, mid - 14);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
let dummyParts: THREE.Material[] | undefined;
const partsOfDummy = () => dummyParts ??= [
  new THREE.MeshPhysicalMaterial({ map: paintDummy(), roughness: 0.8, envMapIntensity: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.35 }),
  new THREE.MeshStandardMaterial({ color: 0xffc247, roughness: 0.5 }),
];

export class Wafer extends THREE.Mesh<THREE.BufferGeometry, THREE.Material[]> {
  constructor(readonly label: string, material: THREE.Material[], readonly kind: SpecialKind | null = null) {
    super(waferGeo, material);
    this.castShadow = true;
  }
}

/** One of every design. */
export const mixedLot = () => [...DESIGNS].sort(() => Math.random() - 0.5).map((d) => new Wafer(d.name, partsOf(d)));
/** A full FOUP of a single design. */
export function plainLot() {
  const d = DESIGNS[Math.floor(Math.random() * DESIGNS.length)];
  return DESIGNS.map(() => new Wafer(d.name, partsOf(d)));
}
export const specialLot = (kind: SpecialKind, size: number) =>
  Array.from({ length: size }, () => new Wafer(SPECIALS[kind].label, partsOfSpecial(kind), kind));
/** No pattern: only a smooth film, which changes colour with the angle. */
let blanketParts: THREE.Material[] | undefined;
const partsOfBlanket = () => blanketParts ??= [
  new THREE.MeshPhysicalMaterial({
    color: 0x7d93b5, metalness: 0.85, roughness: 0.16, envMapIntensity: 1.1,
    iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessMinimum: 320, iridescenceThicknessMaximum: 320,
  }),
  silicon,
];
/** size: its share of 300 mm. */
export const blanketLot = (size: number) => DESIGNS.map(() => {
  const wafer = new Wafer(`Blanket wafer, ${Math.round(size * 300)} mm`, partsOfBlanket());
  wafer.scale.set(size, 1, size);
  return wafer;
});
export const dummyLot = () => DESIGNS.map(() => new Wafer('Carbon fiber calibration wafer', partsOfDummy()));

/* ---------- Breakage ---------- */

function cut(poly: Pt[], p: Pt, ang: number): Pt[][] {
  const nx = Math.cos(ang), nz = Math.sin(ang);
  const side = (q: Pt) => (q[0] - p[0]) * nx + (q[1] - p[1]) * nz;
  const a: Pt[] = [], b: Pt[] = [];
  poly.forEach((q, i) => {
    const r = poly[(i + 1) % poly.length], s = side(q), t = side(r);
    (s >= 0 ? a : b).push(q);
    if (s * t < 0) {
      const k = s / (s - t);
      const m: Pt = [q[0] + (r[0] - q[0]) * k, q[1] + (r[1] - q[1]) * k];
      a.push(m); b.push(m);
    }
  });
  return [a, b].filter((x) => x.length > 2);
}
const center = (p: Pt[]): Pt => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
const area = (p: Pt[]) => Math.abs(p.reduce((s, q, i) => {
  const r = p[(i + 1) % p.length];
  return s + q[0] * r[1] - r[0] * q[1];
}, 0)) / 2;

type Shard = { mesh: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3; rest: boolean };

/** What is left of a wafer. With a single piece it is a wafer that did not break, tumbling to the floor. */
export class Debris {
  readonly group = new THREE.Group();
  private shards: Shard[] = [];

  constructor(wafer: Wafer, velocity: THREE.Vector3, normal: THREE.Vector3, pieces = 32) {
    const polys = [rim(48, false)];
    while (polys.length < pieces) {
      // Always split the biggest piece. Silicon <100> cleaves mostly along two perpendicular directions.
      polys.sort((p, q) => area(q) - area(p));
      const p = polys.shift()!;
      const ang = Math.random() < 0.55 ? Math.floor(rnd(0, 2)) * Math.PI / 2 + rnd(-0.12, 0.12) : rnd(0, Math.PI);
      const c = center(p), j = Math.sqrt(area(p)) * 0.25;
      polys.push(...cut(p, [c[0] + rnd(-j, j), c[1] + rnd(-j, j)], ang));
    }
    wafer.updateMatrixWorld();
    for (const p of polys) {
      const c = center(p);
      const mesh = new THREE.Mesh(prism(p, c[0], c[1]), wafer.material);
      mesh.position.set(c[0], 0, c[1]).applyMatrix4(wafer.matrixWorld);
      mesh.quaternion.copy(wafer.quaternion);
      mesh.scale.copy(wafer.scale);
      mesh.castShadow = true;
      const out = mesh.position.clone().sub(wafer.position).multiplyScalar(rnd(3, 9));
      const v = velocity.clone().multiplyScalar(rnd(0.12, 0.42)).add(out);
      const into = v.dot(normal);
      if (into < 0) v.addScaledVector(normal, -1.4 * into);
      v.addScaledVector(normal, rnd(1, 7));
      v.y += rnd(0, 3);
      this.shards.push({ mesh, v, w: new THREE.Vector3(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14)), rest: false });
      this.group.add(mesh);
    }
  }

  update(dt: number) {
    for (const s of this.shards) {
      if (s.rest) continue;
      const { mesh, v, w } = s;
      v.y -= 14 * dt;
      mesh.position.addScaledVector(v, dt);
      mesh.rotation.x += w.x * dt;
      mesh.rotation.y += w.y * dt;
      mesh.rotation.z += w.z * dt;
      if (mesh.position.y < 0.03) {
        mesh.position.y = 0.03;
        v.set(v.x * 0.6, Math.abs(v.y) * 0.32, v.z * 0.6);
        w.multiplyScalar(0.5);
        if (v.length() < 0.9) {
          s.rest = true;
          mesh.position.y = rnd(0.02, 0.045);
          mesh.rotation.set(rnd(-0.04, 0.04), mesh.rotation.y, rnd(-0.04, 0.04));
        }
      }
    }
  }
  dispose() {
    this.group.removeFromParent();
    for (const s of this.shards) s.mesh.geometry.dispose();
  }
}
