import * as THREE from 'three';

/* The cartoon look that zombies and people share: flat shades, an ink outline, a rim of light, and colours that differ per figure. Drawn by instancing. */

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

const steps = new THREE.DataTexture(new Uint8Array([95, 175, 255]), 3, 1, THREE.RedFormat);
steps.minFilter = steps.magFilter = THREE.NearestFilter;
steps.needsUpdate = true;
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
export const toon = takeDyes(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: steps }), true);
export const lit = takeDyes(new THREE.MeshBasicMaterial({ vertexColors: true }), false);
const ink = new THREE.MeshBasicMaterial({ color: 0x0b0a10, side: THREE.BackSide });
/** The same shape a little fatter, drawn inside out: an outline. Corners move as one, or the outline would come apart there. */
function outlineOf(geo: THREE.BufferGeometry) {
  const g = geo.clone();
  const p = g.attributes.position, n = g.attributes.normal;
  const corners = new Map<string, THREE.Vector3>();
  const at = Array.from({ length: p.count }, (_, i) => {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e4)).join();
    if (!corners.has(key)) corners.set(key, new THREE.Vector3());
    return corners.get(key)!.add(new THREE.Vector3().fromBufferAttribute(n, i));
  });
  for (const c of corners.values()) c.normalize().multiplyScalar(0.034);
  at.forEach((c, i) => p.setXYZ(i, p.getX(i) + c.x, p.getY(i) + c.y, p.getZ(i) + c.z));
  return g;
}

/** An instanced mesh, with an ink outline that shares its instances. The geometry is taken over: use it for one batch only. */
export function makeBatch(root: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material, most: number, outlined: boolean, shadow = outlined) {
  const outline = outlined ? new THREE.InstancedMesh(outlineOf(geo), ink, most) : null;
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
  return { m, outline, dyes };
}

export type Batch = ReturnType<typeof makeBatch>;
export interface Dyes { suit: THREE.Color; skin: THREE.Color; glow: THREE.Color }
export const WHITE = new THREE.Color(1, 1, 1);

/** Sets what a batch draws in this frame. The colour goes over the whole instance, dyes included. */
export function fill({ m, outline, dyes }: Batch, put: (add: (who: Dyes, at: THREE.Matrix4, color: THREE.Color) => void) => void) {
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
  if (outline) outline.count = n;
  if (!n && !had) return;
  for (const a of [m.instanceMatrix, m.instanceColor!, ...Object.values(dyes)]) a.needsUpdate = true;
}
