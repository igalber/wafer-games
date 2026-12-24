import * as THREE from 'three';
import { inkOf, outlineOf, steps } from './toon';

/* What zombies and people add to the cartoon style of toon.ts: a rim of light, and colours that differ per figure. Drawn by instancing. */

/** Colours that stand for something that differs per figure: its suit, skin and glow. */
export const SUIT = 0xf2f5f0, FOLD = 0xc3cbc6, SKIN = 0x9ccf6a, SORE = 0x5f8a45, GLOW = 0xff00ff;
/** Which dye goes over each of them (suit, skin, glow), and how dark it gets. */
const DYED = [[SUIT, 0, 0.93], [FOLD, 0, 0.68], [SKIN, 1, 1], [SORE, 1, 0.5], [GLOW, 2, 1]].map(([color, dye, shade]) => ({ color: new THREE.Color(color), dye, shade }));
/** Marks the vertices to be dyed, by their colour. */
function dyed(geo: THREE.BufferGeometry) {
  const c = geo.attributes.color, dyes = new Float32Array(c.count * 3);
  for (let i = 0; i < c.count; i++) {
    const is = DYED.find(({ color }) => Math.abs(color.r - c.getX(i)) + Math.abs(color.g - c.getY(i)) + Math.abs(color.b - c.getZ(i)) < 1e-4);
    if (!is) continue;
    c.setXYZ(i, is.shade, is.shade, is.shade);
    dyes[i * 3 + is.dye] = 1;
  }
  geo.setAttribute('dyes', new THREE.BufferAttribute(dyes, 3));
  return geo;
}

/** Lets a material take the dyes of each figure. The shaded one also gets a hard rim of light in the colour of its glow. */
function takeDyes<T extends THREE.Material>(material: T, rim: boolean) {
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 dyes, dyeSuit, dyeSkin, dyeGlow;\nvarying vec3 vRim;')
      .replace('#include <color_vertex>', `#include <color_vertex>
        vColor.rgb *= mix(vec3(1.), dyeSuit, dyes.x) * mix(vec3(1.), dyeSkin, dyes.y) * mix(vec3(1.), dyeGlow, dyes.z);
        vRim = dyeGlow;`);
    if (rim) s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRim;')
      .replace('#include <opaque_fragment>', `float edge = 1. - saturate(dot(normal, normalize(vViewPosition)));
        outgoingLight += vRim * smoothstep(.6, .66, edge) * saturate(.25 + normal.y) * .5;
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `dyes-${rim}`;
  return material;
}
export const dyedToon = takeDyes(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: steps }), true);
export const dyedLit = takeDyes(new THREE.MeshBasicMaterial({ vertexColors: true }), false);
const ink = inkOf(0.034);
/** Distance from the camera within which a figure in the open is drawn with its outline and face, and with a shadow. */
export const NEAR = 110, SHADED = 60;
const fadingInk = inkOf(0.034, [60, NEAR]);

/** An instanced mesh, with an ink outline that shares its instances. The geometry is taken over: use it for one batch only. */
export function makeBatch(root: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material, most: number, outlined: boolean, shadow = outlined, fades = false) {
  const outline = outlined ? new THREE.InstancedMesh(outlineOf(geo), fades ? fadingInk : ink, most) : null;
  const dye = () => new THREE.InstancedBufferAttribute(new Float32Array(most * 3), 3);
  const dyes = { dyeSuit: dye(), dyeSkin: dye(), dyeGlow: dye() };
  const m = new THREE.InstancedMesh(dyed(geo), material, most);
  for (const [name, a] of Object.entries(dyes)) geo.setAttribute(name, a);
  // Allocated up front, so that the shader is compiled with instance colours from the start.
  m.setColorAt(0, new THREE.Color());
  if (outline) outline.instanceMatrix = m.instanceMatrix;
  for (const o of [m, outline]) {
    if (!o) continue;
    o.frustumCulled = false; // The instances move, so the cached bounds would go stale.
    o.count = 0;
    root.add(o);
  }
  m.castShadow = shadow;
  const batch = { m, outline, dyes, shaded: Infinity };
  // The shadow pass draws the same mesh, but only the first instances.
  let all = 0;
  m.onBeforeShadow = () => {
    all = m.count;
    m.count = Math.min(all, batch.shaded);
  };
  m.onAfterShadow = () => { m.count = all; };
  return batch;
}

export type Batch = ReturnType<typeof makeBatch>;
export interface Dyes { suit: THREE.Color; skin: THREE.Color; glow: THREE.Color }
export const WHITE = new THREE.Color(1, 1, 1);

/**
 * Sets what a batch draws in this frame. The colour goes over the whole instance, dyes included.
 * With limits, only the first instances get an outline (`inked`) and a shadow (`shaded`), so add the nearest first.
 */
export function fill(batch: Batch, put: (add: (who: Dyes, at: THREE.Matrix4, color: THREE.Color) => void) => void, { inked = Infinity, shaded = Infinity } = {}) {
  const { m, outline, dyes } = batch;
  batch.shaded = shaded;
  let n = 0;
  put((who, at, color) => {
    m.setMatrixAt(n, at);
    m.setColorAt(n, color);
    who.suit.toArray(dyes.dyeSuit.array, n * 3);
    who.skin.toArray(dyes.dyeSkin.array, n * 3);
    who.glow.toArray(dyes.dyeGlow.array, n * 3);
    n++;
  });
  const had = m.count;
  m.count = n;
  if (outline) outline.count = Math.min(n, inked);
  if (!n && !had) return;
  for (const a of [m.instanceMatrix, m.instanceColor!, ...Object.values(dyes)]) a.needsUpdate = true;
}
