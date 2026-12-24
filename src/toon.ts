import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* The cartoon style: light in three steps and an ink outline. Zombies and people build on it in figure.ts.
 * For machines, a `Kit` collects the parts of a model and merges them, so that a whole machine is one mesh and its outline another. */

export const WHITE = 0xe9eef0, LIGHT = 0xc6d0d6, GREY = 0x8b98a3, STEEL = 0x66747f, DARK = 0x2b343d, BLACK = 0x10161c, GLASS = 0x18303f;
export const YELLOW = 0xffc93a, COPPER = 0xd98245, BLUE = 0x3f8fd8, VIOLET = 0xb48cff, RED = 0xff4a4a, AMBER = 0xffb52e, GREEN = 0x5dff9b;

export type Span = [from: number, to: number];
export type Look = {
  /** Takes a colour that is given later: per instance, or by `tinted`. The colour given here is then only a shade. */
  accent?: boolean;
  /** 1 ignores the light in the fab. Above 1 it also blinks, and the fraction is when. */
  glow?: number;
  /** Which models it is in. The coarse one gets only what shows from afar. */
  on?: 'near' | 'far' | 'both';
  ink?: boolean;
  /** Width of the cut edges, which catch the light. */
  bevel?: number;
};

/** The sides are given by where they start and end. */
function block([x0, x1]: Span, [y0, y1]: Span, [z0, z1]: Span, underside: boolean) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  if (!underside) g.setIndex(Array.from(g.index!.array).filter((_, i) => Math.floor(i / 6) !== 3));
  return g;
}

/** Slanted bars for black and yellow stripes, side by side along X and facing +Z. */
export function slashes(width: number, height: number, n: number) {
  const w = width / n / 2;
  return mergeGeometries(Array.from({ length: n }, (_, i) => {
    const g = new THREE.PlaneGeometry(w, height), p = g.attributes.position;
    for (let k = 0; k < 4; k++) p.setX(k, p.getX(k) + (p.getY(k) > 0 ? w / 2 : -w / 2));
    return g.translate(w * (1 + i * 2) - width / 2, 0, 0);
  }));
}

/** Collects the parts of a model. */
export class Kit {
  private near: THREE.BufferGeometry[] = [];
  private far: THREE.BufferGeometry[] = [];
  private inked: THREE.BufferGeometry[] = [];
  /** hangs: may be seen from below, so that parts need undersides. */
  constructor(private hangs = false) {}

  add(geo: THREE.BufferGeometry, color: number, { accent = false, glow = 0, on = 'near', ink = false }: Look = {}) {
    const c = new THREE.Color(color), n = geo.attributes.position.count;
    const fill = (values: number[]) => new THREE.Float32BufferAttribute(Array.from({ length: n }, () => values).flat(), values.length);
    geo.setAttribute('color', fill([c.r, c.g, c.b]));
    geo.setAttribute('mark', fill([accent ? 1 : 0, glow]));
    geo.deleteAttribute('uv');
    if (!geo.index) geo.setIndex(Array.from({ length: n }, (_, i) => i));
    if (on !== 'far') this.near.push(geo);
    if (on !== 'near') this.far.push(geo);
    if (ink && on !== 'far') this.inked.push(geo);
    return this;
  }
  box(x: Span, y: Span, z: Span, color: number, look: Look = {}) {
    const { bevel = 0, on = 'near', ink = true } = look;
    const under = this.hangs || y[0] >= 0.5;
    if (!bevel) return this.add(block(x, y, z, under), color, { ...look, ink });
    // The cut edges are only for near by; the outline and the coarse model make do with a plain block.
    if (on === 'both') this.add(block(x, y, z, under), color, { ...look, on: 'far' });
    const cut = (s: Span): Span => [s[0] + bevel, s[1] - bevel];
    const [ix, iy, iz] = [cut(x), cut(y), cut(z)];
    const at: number[] = [], edges: number[] = [], sills: number[] = [];
    const quad = (to: number[], a: number[], b: number[], c: number[], d: number[]) => to.push(...a, ...b, ...c, ...a, ...c, ...d);
    quad(at, [x[1], iy[0], iz[1]], [x[1], iy[0], iz[0]], [x[1], iy[1], iz[0]], [x[1], iy[1], iz[1]]);
    quad(at, [x[0], iy[0], iz[0]], [x[0], iy[0], iz[1]], [x[0], iy[1], iz[1]], [x[0], iy[1], iz[0]]);
    quad(at, [ix[0], iy[0], z[1]], [ix[1], iy[0], z[1]], [ix[1], iy[1], z[1]], [ix[0], iy[1], z[1]]);
    quad(at, [ix[1], iy[0], z[0]], [ix[0], iy[0], z[0]], [ix[0], iy[1], z[0]], [ix[1], iy[1], z[0]]);
    // Around the top, and down the four corners.
    quad(edges, [x[1], iy[1], iz[1]], [x[1], iy[1], iz[0]], [ix[1], y[1], iz[0]], [ix[1], y[1], iz[1]]);
    quad(edges, [x[0], iy[1], iz[0]], [x[0], iy[1], iz[1]], [ix[0], y[1], iz[1]], [ix[0], y[1], iz[0]]);
    quad(edges, [ix[0], iy[1], z[1]], [ix[1], iy[1], z[1]], [ix[1], y[1], iz[1]], [ix[0], y[1], iz[1]]);
    quad(edges, [ix[1], iy[1], z[0]], [ix[0], iy[1], z[0]], [ix[0], y[1], iz[0]], [ix[1], y[1], iz[0]]);
    for (const [a, b] of [
      [[ix[1], z[1]], [x[1], iz[1]]], [[x[1], iz[0]], [ix[1], z[0]]], [[ix[0], z[0]], [x[0], iz[0]]], [[x[0], iz[1]], [ix[0], z[1]]],
    ]) {
      quad(sills, [a[0], iy[0], a[1]], [b[0], iy[0], b[1]], [b[0], iy[1], b[1]], [a[0], iy[1], a[1]]);
      const top = [Math.abs(a[0] - ix[0]) < bevel * 1.5 ? ix[0] : ix[1], y[1], Math.abs(a[1] - iz[0]) < bevel * 1.5 ? iz[0] : iz[1]];
      edges.push(a[0], iy[1], a[1], b[0], iy[1], b[1], ...top);
    }
    const lid: number[] = [];
    quad(lid, [ix[0], y[1], iz[1]], [ix[1], y[1], iz[1]], [ix[1], y[1], iz[0]], [ix[0], y[1], iz[0]]);
    /** The same upside down, each triangle turned to face out again. */
    const mirrored = (p: number[]) => Array.from({ length: p.length / 9 }, (_, t) => [0, 2, 1].flatMap((k) => {
      const i = t * 9 + k * 3;
      return [p[i], y[0] + y[1] - p[i + 1], p[i + 2]];
    })).flat();
    at.push(...lid, ...(this.hangs ? mirrored(lid) : []));
    edges.push(...(this.hangs ? mirrored(edges) : []), ...sills);
    const raw = (p: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setIndex(Array.from({ length: p.length / 3 }, (_, i) => i));
      g.computeVertexNormals();
      return g;
    };
    if (ink) this.inked.push(block(x, y, z, under));
    this.add(raw(at), color, { ...look, on: 'near', ink: false });
    return this.add(raw(edges), new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.6).getHex(), { ...look, on: 'near', ink: false });
  }
  /** Flat, facing +Z: toward the player, for what stands in the corridor. */
  face(z: number, [x0, x1]: Span, [y0, y1]: Span, color: number, look: Look = {}) {
    return this.add(new THREE.PlaneGeometry(x1 - x0, y1 - y0).translate((x0 + x1) / 2, (y0 + y1) / 2, z), color, look);
  }
  /** Flat, on the front. */
  front(x: number, [y0, y1]: Span, [z0, z1]: Span, color: number, look: Look = {}) {
    return this.add(new THREE.PlaneGeometry(z1 - z0, y1 - y0).rotateY(Math.PI / 2).translate(x, (y0 + y1) / 2, (z0 + z1) / 2), color, look);
  }
  /** Flat, on both ends. */
  ends(z: number, [x0, x1]: Span, [y0, y1]: Span, color: number, look: Look = {}) {
    for (const s of [-1, 1]) this.add(new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateY(s > 0 ? 0 : Math.PI).translate((x0 + x1) / 2, (y0 + y1) / 2, s * z), color, look);
    return this;
  }
  /** Flat, on both sides that face the corridor. */
  flanks(x: number, y: Span, z: Span, color: number, look: Look = {}) {
    this.front(x, y, z, color, look);
    return this.add(new THREE.PlaneGeometry(z[1] - z[0], y[1] - y[0]).rotateY(-Math.PI / 2).translate(-x, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2), color, look);
  }
  /** Turned shape: radius and height of each point, from the bottom up. */
  lathe(points: [number, number][], color: number, look: Look = {}, around = 20) {
    return this.add(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), around), color, { ink: true, ...look });
  }
  /** Upright cylinder. */
  drum(r: number, [y0, y1]: Span, x: number, z: number, color: number, look: Look = {}, around = 10) {
    const side = new THREE.CylinderGeometry(r, r, y1 - y0, around, 1, true).translate(0, (y0 + y1) / 2, 0);
    const lid = new THREE.CircleGeometry(r, around).rotateX(-Math.PI / 2).rotateY(Math.PI / 2).translate(0, y1, 0);
    const floor = this.hangs ? [new THREE.CircleGeometry(r, around).rotateX(Math.PI / 2).rotateY(Math.PI / 2).translate(0, y0, 0)] : [];
    return this.add(mergeGeometries([side, lid, ...floor]).translate(x, 0, z), color, { ink: true, ...look });
  }
  /** Cylinder lying along the corridor. */
  pipe(r: number, x: number, y: number, [z0, z1]: Span, color: number, look: Look = {}, around = 8) {
    return this.add(new THREE.CylinderGeometry(r, r, z1 - z0, around).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2), color, { ink: true, ...look });
  }
  /** Disc or ring standing on the front. */
  round(r: number, [x0, x1]: Span, y: number, z: number, color: number, look: Look = {}, around = 18) {
    return this.add(new THREE.CylinderGeometry(r, r, x1 - x0, around).rotateZ(-Math.PI / 2).translate((x0 + x1) / 2, y, z), color, look);
  }
  dome(r: number, x: number, y: number, z: number, color: number, flat = 1, look: Look = {}) {
    return this.add(new THREE.SphereGeometry(r, 10, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, flat, 1).translate(x, y, z), color, { ink: true, ...look });
  }

  /** Black and yellow stripes. */
  hazard(x: number, [y0, y1]: Span, [z0, z1]: Span, n: number) {
    this.front(x, [y0, y1], [z0, z1], YELLOW, { on: 'both' });
    return this.add(slashes(z1 - z0, y1 - y0, n).rotateY(Math.PI / 2).translate(x + 0.01, (y0 + y1) / 2, (z0 + z1) / 2), BLACK);
  }

  /** Any of the three is empty when nothing was meant for it. */
  build() {
    const merge = (parts: THREE.BufferGeometry[]) => (parts.length ? mergeGeometries(parts) : new THREE.BufferGeometry());
    return { near: merge(this.near), far: merge(this.far), ink: this.inked.length ? outlineOf(mergeGeometries(this.inked.map(bare))) : merge([]) };
  }
}

/** Only the shape, without colours. */
const bare = (g: THREE.BufferGeometry) => new THREE.BufferGeometry().setAttribute('position', g.attributes.position).setAttribute('normal', g.attributes.normal).setIndex(g.index);
/** The same shape for `inkOf`, with the way each corner moves out in place of its normal. Corners move as one, or the outline would come apart there. */
export function outlineOf(geo: THREE.BufferGeometry) {
  const g = bare(geo), p = geo.attributes.position, n = geo.attributes.normal.clone();
  const corners = new Map<string, THREE.Vector3>();
  const at = Array.from({ length: p.count }, (_, i) => {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e4)).join();
    if (!corners.has(key)) corners.set(key, new THREE.Vector3());
    return corners.get(key)!.add(new THREE.Vector3().fromBufferAttribute(n, i));
  });
  for (const c of corners.values()) c.normalize();
  at.forEach((c, i) => n.setXYZ(i, c.x, c.y, c.z));
  return g.setAttribute('normal', n);
}

/* ---------- Materials ---------- */

/** Drives the blinking. */
export const time = { value: 0 };

export const steps = new THREE.DataTexture(new Uint8Array([95, 175, 255]), 3, 1, THREE.RedFormat);
steps.minFilter = steps.magFilter = THREE.NearestFilter;
steps.needsUpdate = true;
export const toon = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: steps });
toon.onBeforeCompile = (s) => {
  s.uniforms.time = time;
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec2 mark;\nattribute vec3 accent;\nuniform float time;\nvarying float vGlow;')
    // Glowing parts keep their colour whatever the shade of the instance.
    .replace('#include <color_vertex>', `#include <color_vertex>
      vGlow = min(mark.y, 1.);
      vColor.rgb = mix(vColor.rgb, color, vGlow) * mix(vec3(1.), accent, mark.x);
      float turn = mark.y * 7.;
      #ifdef USE_INSTANCING
        turn += instanceMatrix[3].z * .37;
      #endif
      if (mark.y > 1.) vColor.rgb *= .35 + .65 * step(.3, fract(time * .6 + turn));`);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vGlow;')
    .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, diffuseColor.rgb, vGlow);\n#include <opaque_fragment>');
};
/** Outline of the given width. With `fade` it thins out between these distances from the camera, for models that turn coarse or many farther away. */
export function inkOf(width: number, fade?: Span) {
  const ink = new THREE.MeshBasicMaterial({ color: 0x0b0a10, side: THREE.BackSide });
  const [near, far] = (fade ?? [0, 0]).map((d) => d.toFixed(1));
  ink.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `vec4 at = vec4(position, 1.);
      #ifdef USE_INSTANCING
        at = instanceMatrix * at;
      #endif
      vec3 transformed = position + normal * ${width.toFixed(3)}${fade ? ` * (1. - smoothstep(${near}, ${far}, distance((modelMatrix * at).xyz, cameraPosition)))` : ''};`);
  };
  ink.customProgramCacheKey = () => `ink-${width}-${near}-${far}`;
  return ink;
}
/** For what stands or hangs close to the camera. */
export const ink = inkOf(0.03);

/** Gives the parts marked `accent` their colour for good. */
export function tinted(g: THREE.BufferGeometry, tint: THREE.ColorRepresentation) {
  const c = new THREE.Color(tint), color = g.attributes.color, mark = g.attributes.mark;
  for (let i = 0; i < color.count; i++) {
    if (!mark.getX(i)) continue;
    color.setXYZ(i, color.getX(i) * c.r, color.getY(i) * c.g, color.getZ(i) * c.b);
    mark.setX(i, 0);
  }
  return g;
}

/** The same two for the hoists and their rails, which hang between the corridor and a camera above them. */
export const overhead = toon.clone(), overheadInk = inkOf(0.03);
overhead.gradientMap = steps;
overhead.onBeforeCompile = toon.onBeforeCompile;
/** For a camera above the hoists: they fade, and lose the outline, which would show through as a dark block. */
export function seeThrough(on: boolean) {
  if (overhead.transparent === on) return;
  overhead.transparent = on;
  overhead.opacity = on ? 0.22 : 1;
  overhead.depthWrite = !on;
  overhead.needsUpdate = true;
  overheadInk.visible = !on;
}

/** A mesh of a model that `build` made, with its outline. What hangs from the ceiling should cast no shadow. */
export function solid({ near, ink: outline }: { near: THREE.BufferGeometry; ink: THREE.BufferGeometry }, shadow = true, hoisted = false) {
  const m = new THREE.Mesh(near, hoisted ? overhead : toon);
  m.castShadow = m.receiveShadow = shadow;
  m.add(new THREE.Mesh(outline, hoisted ? overheadInk : ink));
  return m;
}
