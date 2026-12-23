import * as THREE from 'three';
import { FOUP_COLORS } from './foup';
import { AMBER, BLACK, BLUE, COPPER, DARK, GLASS, GREEN, GREY, inkOf, Kit, LIGHT, RED, type Span, STEEL, time, toon, WHITE, YELLOW } from './toon';

/* The machines along the corridors, in the same cartoon style as the zombies: chunky shapes, light in three steps, ink outline.
 * Each kind is modelled twice, detailed for near the camera and coarse for the rest, and drawn by instancing.
 * A model faces +X. Its front may not pass FRONT, where the corridor begins and wafers bounce off. */

/** Room a tool takes: depth away from the corridor, and width along it. */
export const TOOL_DEPTH = 5, TOOL_WIDTH = 8;
const BACK = -TOOL_DEPTH / 2, FRONT = TOOL_DEPTH / 2, SIDE = TOOL_WIDTH / 2 - 0.05;
/** Most cabinets stop here, so that ports and screens stand out from them. */
const FACE = 1.95;

/** A tool stands on the floor, so it needs no undersides. */
class ToolKit extends Kit {
  /* ---------- Things that many tools have ---------- */

  /** Cabinet on a dark plinth, with seams between its panels and a grille on each end. */
  cabinet(x: Span, top: number, z: Span, color: number, seams = 3) {
    this.box([x[0], x[1] - 0.15], [0, 0.4], [z[0] + 0.1, z[1] - 0.1], DARK, { ink: false });
    this.box(x, [0.3, top], z, color, { bevel: 0.13, on: 'both' });
    for (let i = 1; i < seams; i++) {
      const at = z[0] + ((z[1] - z[0]) * i) / seams;
      this.front(x[1] + 0.01, [0.45, top - 0.2], [at - 0.025, at + 0.025], STEEL);
    }
    return this;
  }
  /** Door seams, grille and warning label on both ends, which is what one sees of the first tool in a row. */
  sides(z: number, top: number) {
    this.ends(z + 0.01, [-0.33, -0.28], [0.5, top - 0.25], STEEL);
    this.ends(z + 0.01, [-2.15, -0.65], [0.75, 1.95], STEEL);
    for (let i = 0; i < 4; i++) this.ends(z + 0.02, [-2.05, -0.75], [0.87 + i * 0.27, 1 + i * 0.27], BLACK);
    this.ends(z + 0.01, [0.1, 0.22], [top * 0.4, top * 0.4 + 0.8], DARK); // Handle.
    for (const s of [-1, 1]) {
      const sign = new THREE.CircleGeometry(0.42, 3).rotateZ(Math.PI / 2).rotateY(s > 0 ? 0 : Math.PI).translate(1, top * 0.4 + 0.4, s * (z + 0.02));
      this.add(sign, YELLOW).ends(z + 0.03, [0.96, 1.04], [top * 0.4 + 0.35, top * 0.4 + 0.6], BLACK);
    }
    return this.ends(z + 0.01, [BACK + 0.15, FACE - 0.15], [top - 0.62, top - 0.42], 0xffffff, { accent: true, on: 'both' });
  }
  /** Glowing line in the colour of the zone. */
  strip(x: number, y: number, z: Span) {
    return this.front(x, [y - 0.09, y + 0.09], z, 0xffffff, { accent: true, glow: 1, on: 'both' });
  }
  /** Load port, with or without a FOUP on it. */
  port(z: number, foup: number | null) {
    this.box([FACE - 0.05, FRONT - 0.1], [0.3, 1.45], [z - 0.8, z + 0.8], GREY);
    this.box([FACE - 0.05, FRONT + 0.1], [1.45, 1.65], [z - 0.98, z + 0.98], DARK);
    for (const [i, c] of [GREEN, AMBER].entries()) this.front(FRONT + 0.11, [1.5, 1.6], [z + 0.3 + i * 0.25, z + 0.45 + i * 0.25], c, { glow: i ? 1 : 1.2 + Math.abs(z) / 9 });
    if (foup === null) return this.front(FACE + 0.01, [1.75, 3.35], [z - 0.8, z + 0.8], STEEL).front(FACE + 0.02, [1.9, 3.2], [z - 0.65, z + 0.65], DARK);
    const c = FOUP_COLORS[foup % FOUP_COLORS.length];
    this.box([FACE - 0.05, FRONT + 0.05], [1.68, 3.3], [z - 0.84, z + 0.84], c, { bevel: 0.1, on: 'both' });
    this.box([FACE + 0.05, FRONT - 0.05], [3.3, 3.52], [z - 0.35, z + 0.35], WHITE);
    // The wafers inside show through.
    for (let i = 0; i < 4; i++) this.front(FRONT + 0.06, [1.95 + i * 0.28, 2.05 + i * 0.28], [z - 0.6, z + 0.6], BLACK);
    return this;
  }
  /** Signal tower. */
  signal(x: number, top: number, z: number) {
    this.drum(0.05, [top, top + 0.35], x, z, DARK, { ink: false }, 6);
    for (const [i, c] of [GREEN, AMBER, RED].entries()) {
      this.drum(0.15, [top + 0.35 + i * 0.27, top + 0.6 + i * 0.27], x, z, i ? new THREE.Color(c).multiplyScalar(0.3).getHex() : c, { glow: i ? 0 : 1.3 }, 8);
    }
    return this.box([x - 0.12, x + 0.12], [top, top + 0.9], [z - 0.12, z + 0.12], GREEN, { on: 'far', glow: 1.3 });
  }
  /** Screen with a picture made of bars. */
  screen(x: number, [y0, y1]: Span, [z0, z1]: Span, color: number, bars: number[]) {
    this.box([x - 0.05, x + 0.14], [y0, y1], [z0, z1], DARK);
    this.front(x + 0.15, [y0 + 0.1, y1 - 0.1], [z0 + 0.1, z1 - 0.1], 0x0c3a52, { glow: 1, on: 'both' });
    const step = (z1 - z0 - 0.4) / bars.length;
    bars.forEach((h, i) => this.front(x + 0.16, [y0 + 0.2, y0 + 0.2 + h * (y1 - y0 - 0.45)], [z0 + 0.2 + i * step, z0 + 0.2 + (i + 0.7) * step], color, { glow: i === 2 ? 1.6 : 1 }));
    return this;
  }
  /** Window with a frame. */
  pane(x: number, [y0, y1]: Span, [z0, z1]: Span, color = GLASS, glow = 0) {
    this.front(x, [y0 - 0.12, y1 + 0.12], [z0 - 0.12, z1 + 0.12], STEEL);
    this.front(x + 0.01, [y0, y1], [z0, z1], color, { glow, on: 'both' });
    return this;
  }
  /** Two slanted streaks of reflected light on a window, from z toward -Z. */
  gleam(x: number, [y0, y1]: Span, z: number) {
    for (const [w, d] of [[0.28, 0], [0.1, 0.42]]) {
      const lean = (y1 - y0) * 0.35, g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([[d, y0], [d + w, y0], [d + w + lean, y1], [d + lean, y1]].flatMap(([along, y]) => [x, y, z - along]), 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.computeVertexNormals();
      this.add(g, 0x9fd4ea, { glow: 1 });
    }
    return this;
  }
}

const ALL: Span = [-SIDE, SIDE];
/** All the kinds of tools. */
const MODELS = {
  /** Three ports, a window with the robot behind it, and fans on the roof: what the player's own cell looks like from outside. */
  sorter() {
    const k = new ToolKit().cabinet([BACK, FACE], 5.9, ALL, WHITE).sides(SIDE, 5.9);
    k.port(-2.5, 0).port(0, null).port(2.5, 1).pane(FACE + 0.02, [3.75, 4.85], [-3.3, 3.3]);
    // The robot, holding a wafer.
    k.front(FACE + 0.04, [3.75, 4.2], [-0.75, -0.35], LIGHT).front(FACE + 0.04, [4.2, 4.34], [-0.7, 0.9], LIGHT).front(FACE + 0.05, [4.36, 4.44], [0.5, 1.9], 0xc9a0f0, { glow: 1 });
    k.gleam(FACE + 0.06, [3.75, 4.85], 2.6).strip(FACE + 0.02, 5.4, [-3.7, 3.7]);
    for (const z of [-2.5, 0, 2.5]) k.box([-1.9, 1.3], [5.9, 6.25], [z - 1, z + 1], LIGHT, { on: z ? 'near' : 'both' }).drum(0.7, [6.25, 6.29], -0.3, z, DARK, { ink: false }, 10);
    return k.signal(1.4, 5.9, 3.5);
  },
  /** Lithography: the biggest and smoothest box in the fab, in yellow light. */
  scanner() {
    const k = new ToolKit().cabinet([BACK, FACE + 0.2], 6.5, ALL, WHITE, 1).sides(SIDE, 6.5), x = FACE + 0.22;
    k.front(x, [0.4, 2.3], [-1.35, 3.8], LIGHT).front(x + 0.01, [0.5, 2.2], [1.2, 1.26], STEEL);
    k.front(x, [2.3, 2.75], [-3.8, 3.8], 0xffffff, { accent: true, on: 'both' });
    k.pane(x + 0.01, [3.2, 5.5], [-1.1, 3.2], 0xc98a1c, 1);
    // Lens column over a wafer, and the light that comes out of it.
    for (const [r, y0, y1, c] of [[0.75, 4.9, 5.5, WHITE], [0.95, 4.55, 4.9, GREY], [0.6, 4.2, 4.55, WHITE]] as const) k.front(x + 0.03, [y0, y1], [1.1 - r, 1.1 + r], c);
    k.front(x + 0.03, [3.5, 4.2], [0.92, 1.28], 0xd9b3ff, { glow: 1 }).front(x + 0.04, [3.4, 3.5], [0, 2.2], 0x8d6cf0, { glow: 1 }).front(x + 0.03, [3.2, 3.4], [-0.4, 2.6], DARK);
    k.gleam(x + 0.05, [3.2, 5.5], 0.5).screen(x, [3.4, 4.7], [-3.4, -1.7], AMBER, [0.4, 0.8, 0.6, 1, 0.5]);
    k.box([x - 0.1, FRONT + 0.1], [1.9, 2.05], [-3.4, -1.7], DARK).strip(x, 6, [-3.7, 3.7]);
    // Laser and its beam line.
    k.box([-2.1, 0.6], [6.5, 7.2], [-3.4, -0.6], LIGHT, { bevel: 0.1, on: 'both' }).pipe(0.32, -0.7, 6.9, [-0.6, 3.4], BLUE).pipe(0.42, -0.7, 6.9, [1.1, 1.45], DARK);
    return k.signal(1.6, 6.5, 3.5);
  },
  /** Etching: a cluster of plasma chambers behind a front with two ports. */
  etcher() {
    const k = new ToolKit().cabinet([0.3, FACE], 4.9, ALL, WHITE).cabinet([BACK, 0.3], 3.1, ALL, GREY, 1).sides(SIDE, 3.1);
    k.port(-2.4, 3).port(2.4, 4).pane(FACE + 0.02, [2, 4], [-0.9, 0.9], 0x4a2470, 1);
    k.front(FACE + 0.03, [2.7, 3.3], [-0.6, 0.6], 0xb45cff, { glow: 1 }).front(FACE + 0.04, [2.88, 3.1], [-0.4, 0.4], 0xffd9ff, { glow: 1.1 });
    k.gleam(FACE + 0.05, [2, 4], 0.7).screen(FACE, [3.75, 4.35], [1.6, 3.2], 0xc18cff, [0.6, 1, 0.3, 0.7]).strip(FACE + 0.02, 4.6, [-3.7, 3.7]);
    for (const z of [-2.55, 0, 2.55]) {
      k.drum(1.08, [3.1, 3.5], -1.2, z, STEEL).drum(0.95, [3.5, 3.85], -1.2, z, 0xb45cff, { glow: 1, ink: false }).drum(1.05, [3.85, 4.6], -1.2, z, LIGHT);
      k.dome(1.05, -1.2, 4.6, z, WHITE, 0.55).drum(0.25, [5.1, 5.55], -1.2, z, COPPER, {}, 8);
      k.box([-2.15, -0.25], [3.1, 4.9], [z - 0.95, z + 0.95], LIGHT, { on: 'far' });
    }
    return k.pipe(0.13, -1.2, 5.5, [-3.5, 3.5], COPPER).signal(1.2, 4.9, 3.5);
  },
  /** Deposition: a pair of tall furnaces, red hot inside. */
  furnace() {
    const k = new ToolKit().sides(SIDE, 7);
    for (const [i, s] of [-1, 1].entries()) {
      const z = s * 1.98;
      k.cabinet([BACK, FACE], 7, [z - 1.9, z + 1.9], i ? LIGHT : WHITE, 1).port(z, i ? 2 : 0);
      k.pane(FACE + 0.02, [3.9, 6.2], [z - 0.8, z + 0.8], 0x5a1c0c, 1);
      k.front(FACE + 0.04, [3.9, 6], [z - 0.5, z + 0.5], 0xff6a1c, { glow: 1 }).front(FACE + 0.05, [3.9, 5.8], [z - 0.26, z + 0.26], 0xffd35c, { glow: 1 });
      for (let n = 0; n < 5; n++) k.front(FACE + 0.06, [4.1 + n * 0.4, 4.2 + n * 0.4], [z - 0.62, z + 0.62], 0x4a2018);
      k.gleam(FACE + 0.07, [3.9, 6.2], z + 0.7).strip(FACE + 0.02, 6.65, [z - 1.7, z + 1.7]);
      k.drum(0.42, [7, 7.5], -0.9, z, STEEL, {}, 10).drum(0.55, [7, 7.12], -0.9, z, DARK, { ink: false }, 10);
    }
    return k.pipe(0.3, -0.9, 7.45, [-2.4, 2.4], STEEL).signal(1.4, 7, 0);
  },
  /** Implantation: an ion gun with magnets on top, behind a lot of warnings. */
  implanter() {
    const k = new ToolKit().cabinet([BACK, FACE], 3.9, ALL, GREY, 4).sides(SIDE, 3.9);
    k.port(2.5, 3).hazard(FACE + 0.02, [3.3, 3.7], [-3.75, 1.3], 9).strip(FACE + 0.02, 0.75, [-3.7, 1.3]);
    // Trefoil.
    k.round(0.78, [FACE, FACE + 0.05], 2.1, -2.3, YELLOW, { ink: true });
    for (let i = 0; i < 3; i++) k.add(new THREE.CircleGeometry(0.62, 5, (i * Math.PI * 2) / 3 + Math.PI / 6, Math.PI / 3).rotateY(Math.PI / 2).translate(FACE + 0.06, 2.1, -2.3), BLACK);
    k.round(0.17, [FACE, FACE + 0.07], 2.1, -2.3, YELLOW, {}, 10).screen(FACE, [1.6, 2.7], [-0.9, 0.9], RED, [0.3, 0.5, 1, 0.5, 0.3]);
    k.pipe(0.85, -0.4, 5, [-3.7, 1.4], LIGHT, {}, 10).box([-1.3, 0.5], [3.9, 5.85], [-3.7, 1.4], LIGHT, { on: 'far' });
    for (const z of [-3, -1.6, -0.2]) k.pipe(1.08, -0.4, 5, [z - 0.3, z + 0.3], COPPER, {}, 10);
    k.pipe(0.95, -0.4, 5, [-2.45, -2.2], 0xff7f8e, { glow: 1.4, ink: false }, 10);
    // High voltage end.
    k.box([-2.2, 1.6], [3.9, 6.3], [1.4, 3.8], WHITE, { bevel: 0.13, on: 'both' });
    const bolt = [[4.95, 5.75, 2.55, 2.85], [4.85, 5.15, 2.4, 2.8], [4.3, 5, 2.35, 2.62]];
    for (const [y0, y1, z0, z1] of bolt) k.front(1.63, [y0, y1], [z0, z1], YELLOW, { glow: 1 });
    return k.signal(1.1, 6.3, 3.4);
  },
  /** CMP: turning pads under polishing heads, seen from the corridor, and tanks of slurry. */
  polisher() {
    const k = new ToolKit().cabinet([BACK, FACE], 2.5, ALL, WHITE, 4).cabinet([BACK, -1.2], 5.2, ALL, LIGHT, 1).sides(SIDE, 2.5);
    k.box([BACK, FACE], [5.2, 5.8], ALL, WHITE, { bevel: 0.13, on: 'both' }).strip(FACE + 0.02, 5.5, [-3.7, 3.7]);
    for (const z of [-3.8, -1.3, 1.3, 3.8]) k.box([FACE - 0.3, FACE - 0.05], [2.5, 5.2], [z - 0.1, z + 0.1], STEEL, { on: Math.abs(z) < 2 ? 'both' : 'near' });
    k.front(-1.18, [2.6, 5.1], [-3.8, 3.8], 0x1b4a66, { on: 'both' });
    for (const [i, z] of [-2.55, 0, 2.55].entries()) {
      k.drum(1.1, [2.5, 2.75], 0.35, z, BLUE).drum(0.98, [2.75, 2.8], 0.35, z, DARK, { ink: false });
      k.drum(0.55, [2.95, 3.35], 0.45, z + (i - 1) * 0.2, LIGHT).drum(0.14, [3.35, 5.2], 0.45, z + (i - 1) * 0.2, STEEL, {}, 6).drum(0.6, [2.85, 2.95], 0.45, z + (i - 1) * 0.2, 0xc9a0f0, { glow: 1, ink: false });
      k.front(FACE + 0.02, [0.9, 1.9], [z - 0.85, z + 0.85], i === 1 ? 0x2b9fd6 : LIGHT);
    }
    // Slurry.
    for (const [i, z] of [-2.7, -1.1].entries()) k.drum(0.65, [5.8, 6.9], -1, z, i ? 0x57c2ee : BLUE).dome(0.65, -1, 6.9, z, WHITE, 0.4);
    k.pipe(0.12, -1, 6.3, [-0.5, 3], 0x57c2ee).box([-1.6, -0.4], [5.8, 7], [-3.3, -0.5], BLUE, { on: 'far' });
    return k.screen(FACE, [0.8, 2], [-0.8, 0.8], 0x6fd8ff, [0.9, 0.7, 0.8, 0.4, 0.6]).signal(1.4, 5.8, 3.5);
  },
  /** Metrology: one big eye, and a desk to read what it saw. */
  microscope() {
    const k = new ToolKit().cabinet([BACK, FACE], 2.4, ALL, LIGHT, 4).sides(SIDE, 2.4);
    k.box([-2.3, FACE - 0.1], [2.4, 5.6], [-3.9, 0.7], WHITE, { bevel: 0.3, on: 'both' });
    const x = FACE - 0.1, y = 4, z = -1.6;
    k.add(new THREE.CircleGeometry(1.35, 10).rotateY(Math.PI / 2).translate(x + 0.02, y, z), 0xffffff, { accent: true, glow: 1, on: 'far' }).add(new THREE.CircleGeometry(0.95, 8).rotateY(Math.PI / 2).translate(x + 0.04, y, z), BLACK, { on: 'far' });
    k.round(1.35, [x, x + 0.25], y, z, DARK, { ink: true }).round(1.08, [x, x + 0.3], y, z, 0xffffff, { accent: true, glow: 1 });
    k.round(0.86, [x, x + 0.33], y, z, GLASS).round(0.45, [x, x + 0.36], y, z, BLACK).round(0.2, [x, x + 0.38], y + 0.4, z - 0.38, 0xffffff, { glow: 1 }, 10);
    k.drum(0.95, [5.6, 5.85], -0.5, z, STEEL).dome(0.95, -0.5, 5.85, z, LIGHT, 0.8).box([-1.4, 0.4], [5.6, 6.5], [z - 0.9, z + 0.9], LIGHT, { on: 'far' });
    k.box([-1.6, 1.1], [2.4, 4.9], [1, 3.8], GREY, { bevel: 0.1, on: 'both' }).screen(1.15, [3, 4.7], [1.15, 3.65], GREEN, [0.2, 0.35, 0.9, 0.5, 1, 0.3, 0.25]);
    k.box([1.3, FRONT + 0.1], [2.4, 2.55], [1.1, 3.7], DARK);
    for (let i = 0; i < 3; i++) k.box([1.6 + i * 0.24, 1.76 + i * 0.24], [2.55, 2.62], [1.4, 3.2], LIGHT, { ink: false });
    return k.strip(FACE + 0.02, 2.05, [-3.7, 3.7]).signal(0.6, 4.9, 3.4);
  },
  /** Test: racks full of blinking lights, tied together with fat cables. */
  tester() {
    const k = new ToolKit().sides(SIDE, 5.4);
    for (let i = 0; i < 4; i++) {
      const z = -2.97 + i * 1.98, top = i % 2 ? 6.1 : 5.5;
      k.cabinet([BACK, FACE], top, [z - 0.95, z + 0.95], i % 2 ? LIGHT : GREY, 1);
      k.front(FACE + 0.02, [0.6, top - 0.6], [z - 0.76, z + 0.76], BLACK, { on: 'both' });
      for (let n = 0; n < 6; n++) {
        const y = 0.75 + n * 0.68;
        k.front(FACE + 0.03, [y, y + 0.54], [z - 0.68, z + 0.68], (n + i) % 3 ? DARK : STEEL);
        for (let d = 0; d < 3; d++) k.front(FACE + 0.04, [y + 0.2, y + 0.36], [z - 0.5 + d * 0.27, z - 0.34 + d * 0.27], [GREEN, AMBER, 0x5ad1ff][(n * 2 + i + d) % 3], { glow: 1 + ((n * 7 + i * 3 + d * 5) % 9) / 10 });
      }
      k.strip(FACE + 0.03, top - 0.35, [z - 0.7, z + 0.7]);
      if (i < 3) k.add(new THREE.TorusGeometry(0.98, 0.14, 6, 9, Math.PI).rotateY(Math.PI / 2).translate(0.3 - (i % 2) * 1.2, 5.5, z + 1), [RED, BLUE, YELLOW][i], { ink: true });
    }
    return k.signal(1.4, 6.1, 3.3);
  },
  /** Stocker: shelves of FOUPs up to the ceiling. */
  stocker() {
    const k = new ToolKit().cabinet([BACK, FACE - 0.2], 7, ALL, LIGHT, 1).sides(SIDE, 7), x = FACE - 0.18;
    k.front(x, [0.6, 6.3], [-3.7, 3.7], BLACK, { on: 'both' });
    for (let row = 0; row < 3; row++) {
      const y = 0.75 + row * 1.88;
      k.box([x, FRONT - 0.05], [y - 0.15, y], [-3.75, 3.75], STEEL, { ink: false });
      for (let col = 0; col < 4; col++) {
        const n = row * 5 + col * 3, z = -2.8 + col * 1.87;
        if (n % 7 === 3) continue; // A gap here and there.
        const c = FOUP_COLORS[n % FOUP_COLORS.length];
        k.box([x, FRONT - 0.15], [y, y + 1.35], [z - 0.7, z + 0.7], c).front(FRONT - 0.14, [y + 0.3, y + 1.05], [z - 0.5, z + 0.5], new THREE.Color(c).multiplyScalar(0.45).getHex());
        k.front(FRONT - 0.13, [y + 0.55, y + 0.62], [z - 0.45, z + 0.45], WHITE).front(FRONT - 0.13, [y + 0.8, y + 0.87], [z - 0.45, z + 0.45], WHITE);
      }
      k.front(x + 0.02, [y, y + 1.35], [-3.5 + (row % 2) * 1.9, -0.2 + (row % 2) * 1.9], FOUP_COLORS[row], { on: 'far' });
    }
    for (const z of [-3.82, 3.82]) k.box([x, FRONT], [0.3, 6.7], [z - 0.12, z + 0.12], WHITE);
    return k.box([FACE - 0.3, FRONT], [6.35, 6.95], ALL, WHITE, { on: 'both' }).strip(FRONT + 0.01, 6.65, [-3.7, 3.7]).signal(1.2, 7, 3.4);
  },
};
export type ToolKind = keyof typeof MODELS;

/** Deeper into the picture than this, hardly more than haze is seen: the fog in stage.ts ends at 260. */
const HAZE = 250;
/** Tools nearer to the camera than this are drawn in detail: in the corridor that is played in, and in the others. */
const DETAIL = 62, DETAIL_ASIDE = 42;
const ahead = new THREE.Vector3();

const ink = inkOf(0.05, [DETAIL_ASIDE * 0.6, DETAIL]);

type Tool = { kind: ToolKind; at: THREE.Matrix4; x: number; z: number; reach: number; shade: THREE.Color; accent: THREE.Color };

/** All the tools of the fab. `add` them first, then `build`. */
export class Tools {
  readonly root = new THREE.Group();
  private list: Tool[] = [];
  private batches: { tools: Tool[]; near: THREE.InstancedMesh; ink: THREE.InstancedMesh; far: THREE.InstancedMesh }[] = [];
  /** The view for which `focus` last chose. */
  private eye = new THREE.Vector3(Infinity, 0, 0);
  private ahead = new THREE.Vector3();

  /** Stands at x, z and faces the middle of its corridor: side is -1 for the row on the left. */
  add(kind: ToolKind, x: number, z: number, side: number, shade: number, accent: THREE.ColorRepresentation, aside = false) {
    const at = new THREE.Matrix4().makeRotationY(side < 0 ? 0 : Math.PI).setPosition(x, 0, z);
    this.list.push({ kind, at, x, z, reach: aside ? DETAIL_ASIDE : DETAIL, shade: new THREE.Color(shade, shade * 1.02, shade * 1.05), accent: new THREE.Color(accent) });
  }

  build() {
    for (const kind of Object.keys(MODELS) as ToolKind[]) {
      const tools = this.list.filter((t) => t.kind === kind);
      if (!tools.length) continue;
      const model = MODELS[kind]().build();
      const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, painted: boolean) => {
        const m = new THREE.InstancedMesh(geo, mat, tools.length);
        m.frustumCulled = false; // Which tools are in it changes, so the cached bounds would go stale.
        m.count = 0;
        if (painted) {
          m.setColorAt(0, tools[0].shade);
          geo.setAttribute('accent', new THREE.InstancedBufferAttribute(new Float32Array(tools.length * 3), 3));
        }
        this.root.add(m);
        return m;
      };
      const near = mesh(model.near, toon, true), outline = mesh(model.ink, ink, false);
      outline.instanceMatrix = near.instanceMatrix;
      this.batches.push({ tools, near, ink: outline, far: mesh(model.far, toon, true) });
    }
  }

  /** Blinks the lamps. */
  tick(dt: number) { time.value = (time.value + dt) % 1000; }

  /** Decides which tools are drawn, and which of them in detail, whenever the camera has moved or turned a little. */
  focus(camera: THREE.Camera) {
    camera.getWorldDirection(ahead);
    const eye = camera.position;
    if (eye.distanceTo(this.eye) < 3 && ahead.dot(this.ahead) > 0.998) return;
    this.eye.copy(eye);
    this.ahead.copy(ahead);
    for (const { tools, near, ink, far } of this.batches) {
      near.count = far.count = 0;
      for (const t of tools) {
        const dx = t.x - eye.x, dz = t.z - eye.z, away = Math.hypot(dx, dz);
        const depth = dx * ahead.x - eye.y * ahead.y + dz * ahead.z;
        // Behind the camera, with room for the size of a tool and for how far the camera may move and turn before this runs again.
        if (depth < -10 - away * 0.07 || depth > HAZE) continue;
        const m = away < t.reach ? near : far;
        m.setMatrixAt(m.count, t.at);
        m.setColorAt(m.count, t.shade);
        t.accent.toArray(m.geometry.attributes.accent.array, m.count++ * 3);
      }
      ink.count = near.count;
      for (const m of [near, far]) m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = m.geometry.attributes.accent.needsUpdate = true;
    }
  }

  /** For tests and measuring: triangles of each model, and how many tools are drawn in detail. */
  get stats() {
    const size = (m: THREE.InstancedMesh) => m.geometry.index!.count / 3;
    return { detailed: this.batches.reduce((n, b) => n + b.near.count, 0), all: this.list.length, models: this.batches.map((b) => ({ kind: b.tools[0].kind, near: size(b.near), ink: size(b.ink), far: size(b.far), tools: b.tools.length })) };
  }
}
