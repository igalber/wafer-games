import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHILL, IONIZER, KINDS, type ZombieKind } from './balance';
import { HALF_WIDTH } from './fab';
import { ARM, HEIGHT, HIP, LEG, makeSuit, part, SHOULDER } from './suit';

const HIT_R = 1.15;
/** A zombie this close to the robot's axis has reached it. */
export const REACH = 2.7;
/** Most zombies drawn at once, bodies included. */
const CAP = 96;
const MAX_BODIES = 30;
const FALL_TIME = 0.55, LIE_TIME = 6, SINK_TIME = 1.5;
const LIE_Y = 0.46;
/** How far the chin hangs below the neck joint. */
const CHIN = 0.15;

const { lerp, clamp } = THREE.MathUtils;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** Shortest way to turn between two angles. */
export const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
/** Heading from a to b: 0 is down the corridor (-Z), positive is to the right. */
export const bearing = (a: THREE.Vector3, b: THREE.Vector3) => Math.atan2(b.x - a.x, a.z - b.z);

/* ---------- Model. Faces +Z with the feet at the origin; drawn by instancing. Cartoon style: big heads, hands and boots, flat shades, ink outline ---------- */

const BLOOD = 0x9c1526, BLACK = 0x120d10, BONE = 0xfff0c8, SEAM = 0x93a59c, BOOT = 0x4d5f6a, SOLE = 0x262e36;
/** Colours that stand for something that differs per zombie: its suit, skin and glow. */
const SUIT = 0xf2f5f0, FOLD = 0xc3cbc6, SKIN = 0x9ccf6a, SORE = 0x5f8a45, GLOW = 0xff00ff;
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

/** Up to 96 of them are drawn, each several times over, so the small parts are kept coarse. */
const ball = (r: number) => (r > 0.3 ? new THREE.SphereGeometry(r, 14, 9) : new THREE.SphereGeometry(r, 10, 7));
const bead = (r: number) => new THREE.SphereGeometry(r, 6, 4);
const pill = (r: number, h: number) => new THREE.CapsuleGeometry(r, h, 1, 6);
/** Head geometry is modelled small; the joints stay where they are. */
const HEAD = 1.55;
const headPart = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts).scale(HEAD, HEAD, HEAD);

const suit = makeSuit({ suit: SUIT, seam: SEAM, boot: BOOT, glove: SKIN, lens: BLACK, skin: SKIN }, [
  // Hunched back, and the skirt of the hood over the shoulders.
  part(ball(0.44), SUIT, 0, 3.5, -0.2, 1.15, 0.9, 0.8),
  part(new THREE.CylinderGeometry(0.4, 0.76, 0.42, 14, 1, true), SUIT, 0, 3.86, 0, 1, 1, 0.78),
  part(new THREE.TorusGeometry(0.75, 0.045, 4, 16).rotateX(Math.PI / 2), FOLD, 0, 3.66, 0, 1, 1, 0.78),
  // Torn open over the ribs.
  part(ball(0.27), BLOOD, 0.27, 2.86, 0.27, 0.95, 1.15, 0.55),
  part(ball(0.22), BLACK, 0.27, 2.86, 0.33, 0.95, 1.15, 0.5),
  ...[0.13, 0, -0.13].map((y, i) => part(pill(0.038, 0.26 - i * 0.04).rotateZ(Math.PI / 2 + 0.2), BONE, 0.27, 2.87 + y, 0.45)),
  // A patch with stitches.
  part(new THREE.BoxGeometry(0.34, 0.3, 0.06).rotateZ(0.2).rotateY(-0.3), FOLD, -0.26, 3.12, 0.38),
  ...[-0.13, 0, 0.13].map((x) => part(new THREE.BoxGeometry(0.03, 0.11, 0.04), BLACK, -0.29 + x, 3.28 + x * 0.2, 0.41 + x * 0.3)),
], []);

/** Teeth in an arc around the mouth: angle, length. down is -1 for the upper row. */
const teeth = (row: [number, number][], y: number, down: number, r: number) => row.map(([a, h]) =>
  part(new THREE.CylinderGeometry(down > 0 ? 0.022 : 0.045, down > 0 ? 0.045 : 0.022, h, 5), BONE, Math.sin(a) * r, y + (down * h) / 2, 0.13 + Math.cos(a) * r));
/** Hood with a rim around the face, sagging cheeks, nose holes and the upper half of the mouth. */
const headGeo = headPart([
  part(ball(0.44), SUIT, 0, 0.37, -0.06, 1.02, 1.08, 1),
  part(ball(0.3), SUIT, 0, 0.12, -0.12, 1.15, 0.9, 0.95),
  part(new THREE.TorusGeometry(0.365, 0.055, 5, 18), FOLD, 0, 0.35, 0.14, 1, 1.12, 1),
  part(new THREE.TorusGeometry(0.447, 0.016, 3, 12, Math.PI).rotateY(Math.PI / 2), SEAM, 0, 0.38, -0.06, 1, 1.08, 1),
  part(ball(0.36), SKIN, 0, 0.36, 0.13, 1, 1.05, 0.92),
  part(ball(0.13), SKIN, -0.23, 0.2, 0.31, 1, 0.9, 0.8), part(ball(0.13), SKIN, 0.23, 0.2, 0.31, 1, 0.9, 0.8),
  part(ball(0.2), BLACK, 0, 0.1, 0.27, 1.25, 0.75, 0.95),
  ...[-0.035, 0.035].map((x) => part(bead(0.028), BLACK, x, 0.305, 0.455, 0.8, 1.5, 0.8)),
  ...teeth([[-0.62, 0.08], [-0.3, 0.13], [0.02, 0.08], [0.55, 0.12]], 0.2, -1, 0.335),
]);
/** Hangs from its own joint, at JAW. */
const JAW = new THREE.Vector3(0, 0.13 * HEAD, 0.02 * HEAD);
const jawGeo = headPart([
  part(new THREE.SphereGeometry(0.29, 12, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), SKIN, 0, -0.03, 0.13, 1, 0.68, 1),
  part(new THREE.CircleGeometry(0.285, 12).rotateX(-Math.PI / 2), BLACK, 0, -0.03, 0.13),
  part(new THREE.TorusGeometry(0.275, 0.03, 4, 10, Math.PI).rotateX(Math.PI / 2), SORE, 0, -0.03, 0.13),
  part(ball(0.1), 0xe0566a, 0.05, -0.02, 0.32, 0.95, 0.45, 1.5),
  ...teeth([[-0.75, 0.07], [-0.42, 0.1], [0.32, 0.07], [0.68, 0.11]], -0.03, 1, 0.27),
]);

/** An eyeball with an iris that glows in the colour of the hazard. */
function eye(x: number, y: number, z: number, r: number, lookX: number, lookY: number) {
  const to = new THREE.Vector3(lookX, lookY, 1).normalize();
  const on = (g: THREE.BufferGeometry, color: number, d: number) => part(g, color, x + to.x * r * d, y + to.y * r * d, z + to.z * r * d);
  return [on(ball(r), 0xfffbe8, 0), on(ball(r * 0.55), GLOW, 0.55), on(ball(r * 0.375), BLACK, 0.76)];
}
/** Eyelid closed from above by the given angle, tilted (positive: angry on the left side of the picture), over a dark socket. */
const lid = (x: number, y: number, z: number, r: number, shut: number, tilt: number) => [
  part(ball(r * 1.28), SORE, x, y, z - r * 0.45, 1, 1, 0.7),
  part(new THREE.SphereGeometry(r * 1.13, 12, 4, 0, Math.PI * 2, 0, 1.25).rotateX(shut).rotateZ(tilt), SKIN, x, y, z),
];
/** Everybody gets one of these pairs of eyes. */
const FACES = [
  // Angry, one eye bulging.
  { eyes: [...eye(-0.17, 0.45, 0.35, 0.185, 0.12, -0.1), ...eye(0.175, 0.45, 0.38, 0.135, -0.15, -0.1)], lids: [...lid(-0.17, 0.45, 0.35, 0.185, 0.25, -0.4), ...lid(0.175, 0.45, 0.38, 0.135, 0.3, 0.45)] },
  // Half asleep, looking two ways.
  { eyes: [...eye(-0.165, 0.45, 0.36, 0.16, -0.3, -0.25), ...eye(0.165, 0.45, 0.36, 0.16, 0.3, 0.02)], lids: [...lid(-0.165, 0.45, 0.36, 0.16, 0.55, 0.12), ...lid(0.165, 0.45, 0.36, 0.16, 0, -0.1)] },
  // One eye has dropped out.
  { eyes: [...eye(0.15, 0.46, 0.35, 0.19, -0.1, -0.1), ...eye(-0.24, 0.2, 0.5, 0.12, -0.2, -0.3)], lids: [
    ...lid(0.15, 0.46, 0.35, 0.19, 0.2, 0.35), part(ball(0.14), SORE, -0.18, 0.46, 0.33, 1, 1, 0.75), part(ball(0.11), BLACK, -0.18, 0.46, 0.385, 1, 1, 0.75),
    part(pill(0.026, 0.2).rotateZ(-0.25), BLOOD, -0.21, 0.35, 0.48),
  ] },
].map(({ eyes, lids }) => ({ eyes: headPart(eyes), lids: headPart(lids) }));

const foreGeo = mergeGeometries([
  part(new THREE.CapsuleGeometry(0.17, ARM * 0.55, 2, 9), SUIT, 0, -0.24),
  // Ragged cuff, with a bare wrist and a big hand.
  part(new THREE.CylinderGeometry(0.17, 0.26, 0.24, 10), SUIT, 0, -0.55), part(new THREE.TorusGeometry(0.235, 0.035, 4, 10).rotateX(Math.PI / 2), FOLD, 0, -0.66),
  part(pill(0.12, 0.2), SKIN, 0, -0.7), part(ball(0.25), SKIN, 0, -ARM - 0.1, 0, 1, 1, 0.8),
  // Fingers bent like claws.
  ...[-0.17, 0, 0.17].map((x) => part(pill(0.085, 0.16).rotateZ(x * 1.4), SKIN, x * 1.15, -ARM - 0.33, 0.02)),
  ...[-0.17, 0, 0.17].map((x) => part(pill(0.075, 0.13).rotateX(0.9), SKIN, x * 1.4, -ARM - 0.5, -0.06)),
  ...[-0.17, 0, 0.17].map((x) => part(new THREE.ConeGeometry(0.05, 0.15, 4).rotateX(Math.PI + 1.2), SORE, x * 1.45, -ARM - 0.56, -0.18)),
]);
const thighGeo = mergeGeometries([suit.thigh, part(ball(0.2), FOLD, 0, -LEG + 0.06, 0.2, 1, 1.1, 0.6)]);
const shinGeo = mergeGeometries([
  part(new THREE.CapsuleGeometry(0.235, LEG * 0.5, 2, 10), SUIT, 0, -0.32),
  part(new THREE.CylinderGeometry(0.29, 0.25, 0.42, 11), BOOT, 0, -LEG + 0.38, 0), part(new THREE.TorusGeometry(0.28, 0.045, 4, 11).rotateX(Math.PI / 2), SEAM, 0, -LEG + 0.58, 0),
  part(ball(0.36), BOOT, 0, -LEG + 0.14, 0.18, 0.85, 0.7, 1.3), part(ball(0.37), SOLE, 0, -LEG - 0.02, 0.18, 0.88, 0.28, 1.32),
]);

const steps = new THREE.DataTexture(new Uint8Array([95, 175, 255]), 3, 1, THREE.RedFormat);
steps.minFilter = steps.magFilter = THREE.NearestFilter;
steps.needsUpdate = true;
/** Lets a material take the dyes of each zombie. The shaded one also gets a hard rim of light in the colour of the hazard. */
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
const toon = takeDyes(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: steps }), true);
const lit = takeDyes(new THREE.MeshBasicMaterial({ vertexColors: true }), false);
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

const cone = (color: number, r: number, h: number, x: number, y: number, z: number, lean = 0, pitch = 0) =>
  part(new THREE.ConeGeometry(r, h, 7).translate(0, h / 2, 0).rotateX(pitch).rotateZ(lean), color, x, y, z);
/** Flat faces, for ice. */
function crystal(color: number, r: number, h: number, x: number, y: number, z: number, lean: number) {
  const g = mergeGeometries([new THREE.CylinderGeometry(r, r * 0.75, h * 0.6, 5).translate(0, h * 0.3, 0), new THREE.ConeGeometry(r, h * 0.4, 5).translate(0, h * 0.8, 0)]).toNonIndexed();
  g.rotateZ(lean).computeVertexNormals();
  return part(g, color, x, y, z);
}
/** Lightning bolt made of three slanted bars. */
const bolt = (x: number, y: number, z: number) => [0, 1, 2].map((i) =>
  part(new THREE.BoxGeometry(0.08, 0.4, 0.06).rotateZ(i % 2 ? -0.9 : 0.6), 0xe8fbff, x + (i % 2 ? 0.05 : -0.03), y - i * 0.27, z));
const wedge = (a: number) => part(new THREE.CircleGeometry(0.25, 10, a, Math.PI / 3), BLACK, 0, 3.15, 0.5);
/** What each hazard puts on them. Glowing pieces ignore the light in the fab. */
const GEAR: { kind: ZombieKind; on: 'head' | 'torso'; geo: THREE.BufferGeometry; glows: boolean }[] = [
  // Slime over the head and shoulders, and bubbles.
  { kind: 'toxic', on: 'head', glows: true, geo: mergeGeometries([
    part(new THREE.SphereGeometry(0.72, 18, 8, 0, Math.PI * 2, 0, 1.15), 0x74ff2e, 0, 0.58, -0.05),
    ...[[-0.5, 0.2, 0.42], [0.1, 0.95, 0.62], [0.55, 0.3, 0.3], [-0.62, 0.4, -0.2]].map(([x, y, z]) => part(new THREE.CapsuleGeometry(0.1, 0.35, 3, 8), 0x5be01c, x, y, z)),
    ...[[0.35, 1.55, 0.1, 0.13], [-0.3, 1.75, 0, 0.09], [0.05, 1.95, 0.1, 0.07]].map(([x, y, z, r]) => part(ball(r), 0xc8ff8a, x, y, z)),
  ]) },
  { kind: 'toxic', on: 'torso', glows: true, geo: mergeGeometries([[-0.45, 3.5, 0.3, 0.6], [0.35, 3.3, 0.42, 0.75], [0.62, 3.6, 0, 0.5]].map(([x, y, z, h]) =>
    part(new THREE.CapsuleGeometry(0.12, h, 3, 8), 0x74ff2e, x, y, z))) },
  // Trefoil sign, and hot spots.
  { kind: 'radiated', on: 'torso', glows: true, geo: mergeGeometries([
    part(new THREE.CylinderGeometry(0.37, 0.37, 0.06, 24).rotateX(Math.PI / 2), 0xffd21f, 0, 3.15, 0.45),
    wedge(0), wedge((Math.PI * 2) / 3), wedge((Math.PI * 4) / 3), part(ball(0.06), 0xffd21f, 0, 3.15, 0.49),
  ]) },
  { kind: 'radiated', on: 'head', glows: true, geo: mergeGeometries([
    ...[0.45, -0.45].flatMap((lean, i) => [
      part(new THREE.TorusGeometry(0.98, 0.028, 4, 26).rotateX(Math.PI / 2 - 0.45).rotateZ(lean), 0xfff07a, 0, 0.85, 0),
      part(bead(0.1), 0xffffff, (i ? -1 : 1) * 0.98 * Math.cos(lean), 0.85 + 0.98 * Math.sin(0.45), 0),
    ]),
    ...[[-0.5, 0.95, 0.3, 0.13], [0.42, 1.08, 0.25, 0.16], [0.62, 0.75, 0.2, 0.1], [-0.2, 1.22, 0.15, 0.1]].map(([x, y, z, r]) => part(bead(r), 0xffb000, x, y, z)),
  ]) },
  // Ice crystals grown out of the head and shoulders, and icicles.
  { kind: 'frozen', on: 'head', glows: false, geo: mergeGeometries([
    ...[[0, 1.05, -0.1, 0.27, 0.75, 0.05], [-0.3, 0.98, -0.05, 0.21, 0.6, 0.5], [0.32, 0.98, -0.1, 0.22, 0.62, -0.55], [-0.55, 0.72, -0.1, 0.17, 0.45, 1.1], [0.56, 0.7, -0.1, 0.17, 0.42, -1.1]].map(([x, y, z, r, h, lean]) => crystal(0xaeeaff, r, h, x, y, z, lean)),
    ...[-0.45, -0.24, 0.02, 0.27, 0.46].map((x, i) => crystal(0xe2f8ff, 0.075, 0.26 + (i % 2) * 0.16, x, 1.02 - Math.abs(x) * 0.35, 0.62 - Math.abs(x) * 0.4, Math.PI)),
  ]) },
  { kind: 'frozen', on: 'torso', glows: false, geo: mergeGeometries([
    ...[-0.78, -0.56, 0.56, 0.8].map((x, i) => crystal(0xe2f8ff, 0.12, 0.6 + (i % 2) * 0.25, x, 3.75, 0.05, Math.PI)),
    ...[-1, 1].flatMap((s) => [crystal(0xaeeaff, 0.2, 0.6, s * 0.66, 3.75, -0.05, -s * 0.6), crystal(0xaeeaff, 0.15, 0.4, s * 0.45, 3.8, -0.25, -s * 0.2)]),
  ]) },
  // On fire.
  { kind: 'plasma', on: 'head', glows: true, geo: mergeGeometries([
    cone(0xd040ff, 0.36, 1.1, 0, 0.85, -0.05), cone(0xff62d8, 0.24, 0.8, -0.35, 0.8, 0, 0.35), cone(0xff62d8, 0.24, 0.75, 0.36, 0.8, 0, -0.35),
    cone(0xffe0ff, 0.17, 0.6, 0, 0.98, 0.22),
  ]) },
  { kind: 'plasma', on: 'torso', glows: true, geo: mergeGeometries([
    cone(0xd040ff, 0.25, 0.8, -0.72, 3.8, 0, 0.45), cone(0xd040ff, 0.25, 0.8, 0.72, 3.8, 0, -0.45),
    part(new THREE.BoxGeometry(0.09, 0.8, 0.05).rotateZ(0.5), 0xff62d8, -0.1, 3.2, 0.44), part(new THREE.BoxGeometry(0.09, 0.6, 0.05).rotateZ(-0.7), 0xff62d8, 0.15, 2.9, 0.44),
  ]) },
  // Hair on end, and bolts.
  { kind: 'shocked', on: 'head', glows: true, geo: mergeGeometries([-1.1, -0.7, -0.3, 0.1, 0.5, 0.9].map((a, i) =>
    cone(i % 2 ? 0x3ad0ff : 0xe8fbff, 0.12, 0.75 + (i % 3) * 0.15, -Math.sin(a) * 0.45, 0.62 + Math.cos(a) * 0.42, -0.05, a))) },
  { kind: 'shocked', on: 'torso', glows: true, geo: mergeGeometries([...bolt(-1, 3.9, 0.25), ...bolt(1, 3.5, 0.25)]) },
  // Management.
  { kind: 'boss', on: 'head', glows: false, geo: mergeGeometries([
    part(new THREE.SphereGeometry(0.76, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0xffc21f, 0, 0.94, -0.05),
    part(new THREE.CylinderGeometry(0.86, 0.92, 0.09, 26), 0xffc21f, 0, 0.96, 0.02),
    part(new THREE.BoxGeometry(0.16, 0.14, 1.3), 0xe09a00, 0, 1.66, -0.05),
  ]) },
  { kind: 'boss', on: 'torso', glows: false, geo: mergeGeometries([
    part(new THREE.BoxGeometry(0.2, 0.16, 0.1), 0xd01830, 0, 3.72, 0.44),
    part(new THREE.ConeGeometry(0.2, 1.1, 4).rotateY(Math.PI / 4), 0xd01830, 0, 3.15, 0.46, 1, 1, 0.3),
    part(new THREE.BoxGeometry(0.28, 0.36, 0.05), 0xffffff, 0.4, 3.1, 0.42), part(new THREE.BoxGeometry(0.2, 0.12, 0.05), 0x2f7fd0, 0.4, 3.18, 0.45),
  ]) },
];
/** What the plain ones have on or in their heads; each wears one of these. */
const EXTRAS = [
  // Face mask torn from one ear.
  [
    part(new THREE.SphereGeometry(0.21, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).rotateY(-0.7), 0x8fd0f0, -0.33, 0.02, 0.27, 1, 0.85, 0.8),
    ...[0.06, 0, -0.06].map((y) => part(new THREE.TorusGeometry(0.17, 0.012, 4, 10, 1.8).rotateX(Math.PI / 2).rotateY(-2.3), 0x5a9cc0, -0.36, y + 0.02, 0.31)),
    part(new THREE.TorusGeometry(0.13, 0.012, 4, 14), 0xffffff, -0.4, 0.2, 0.2),
  ],
  // Goggles pushed up, with one lens gone.
  [
    part(new THREE.TorusGeometry(0.46, 0.04, 4, 16).rotateX(Math.PI / 2 - 0.35), 0x2b3440, 0, 0.6, -0.04, 1, 1, 1),
    ...[-0.15, 0.15].flatMap((x) => [
      part(new THREE.CylinderGeometry(0.135, 0.15, 0.1, 16).rotateX(Math.PI / 2 - 0.55), 0x2b3440, x, 0.74, 0.32),
      part(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 16).rotateX(Math.PI / 2 - 0.55), x < 0 ? 0x38c8ff : BLACK, x, 0.77, 0.365),
    ]),
  ],
  // A wafer that somebody threw earlier.
  [
    part(new THREE.CylinderGeometry(0.34, 0.34, 0.03, 28), 0x8d9cf0, 0, 0, 0),
    part(new THREE.CylinderGeometry(0.3, 0.3, 0.036, 28), 0xc9a0f0, 0, 0, 0),
    ...[-0.18, -0.06, 0.06, 0.18].flatMap((d) => [part(new THREE.BoxGeometry(0.014, 0.042, 0.56), 0x4c57a8, d, 0, 0), part(new THREE.BoxGeometry(0.56, 0.042, 0.014), 0x4c57a8, 0, 0, d)]),
  ].map((g) => g.rotateX(Math.PI / 2 - 0.35).rotateY(0.75).rotateZ(-0.35).translate(0.2, 0.86, 0.04)),
  // The hood is torn, and so is what was under it.
  [
    part(ball(0.27), BLOOD, 0.12, 0.66, 0.04, 1.1, 0.75, 1),
    ...[[0, 0.8, 0.1], [0.14, 0.84, 0.02], [0.27, 0.78, 0.06], [0.08, 0.79, -0.1], [0.23, 0.79, -0.1], [0.17, 0.77, 0.17]].map(([x, y, z]) => part(bead(0.105), 0xf08aa6, x, y, z)),
  ],
].map(headPart);

type Shade = [number, number, number];
/** Suit and skin of each kind. */
const TINT: Record<ZombieKind, { suit: Shade; skin: number }> = {
  walker: { suit: [1, 1, 0.96], skin: 0x9ccf6a }, toxic: { suit: [0.62, 0.95, 0.45], skin: 0xb6dc48 }, radiated: { suit: [1, 0.8, 0.25], skin: 0xd6d85a },
  frozen: { suit: [0.6, 0.85, 1.05], skin: 0x7fbfe0 }, plasma: { suit: [0.6, 0.34, 0.9], skin: 0xe58ad0 }, shocked: { suit: [0.35, 0.52, 1], skin: 0x8fdcc8 },
  boss: { suit: [0.5, 0.13, 0.14], skin: 0x8fc45a },
};
/** Hazards a boss goes through as it loses health. */
const BOSS_STAGES: ZombieKind[] = ['boss', 'toxic', 'plasma'];
const BOSS_SIZE = 1.85;
/** Tint of the ionized ones. */
const ION = new THREE.Color(0.75, 0.5, 1.6), WHITE = new THREE.Color(1, 1, 1);

/** Soft disc of light on the floor around the glowing ones. */
function haloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  r.addColorStop(0, '#fff');
  r.addColorStop(1, '#000');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const joint = (parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
};

/** What dropped a zombie: decides how the body flies and looks. */
export type Cause = 'wafer' | 'headshot' | 'blast' | 'laser' | 'xray' | 'litho' | 'guard' | 'killall';

export class Zombie {
  private root = new THREE.Object3D();
  private torso = joint(this.root);
  private head = joint(this.torso, 0, 4.1);
  private jaw = joint(this.head, JAW.x, JAW.y, JAW.z);
  private arms = [-1, 1].map((s) => joint(this.torso, s * 0.68, SHOULDER));
  private fores = this.arms.map((a) => joint(a, 0, -ARM));
  private legs = [-1, 1].map((s) => joint(this.root, s * 0.28, HIP));
  private shins = this.legs.map((l) => joint(l, 0, -LEG));
  /** Joints in the order of Zombies.parts. */
  readonly joints = [[this.torso], [this.head], [this.jaw], this.arms, this.fores, this.legs, this.shins];
  get headMatrix() { return this.head.matrixWorld; }
  /** Whether something at this height hits the head rather than the body. */
  headAt(y: number) { return y >= this.head.matrixWorld.elements[13] - CHIN * this.root.scale.y; }
  get torsoMatrix() { return this.torso.matrixWorld; }
  /** Which of FACES and EXTRAS it has. */
  readonly face: number;
  readonly extra = Math.floor(rnd(0, EXTRAS.length));
  /** Colour of its glow and goo. */
  readonly glow = new THREE.Color();
  private stage = 0;
  private clock = rnd(0, 9);
  readonly suit = new THREE.Color();
  readonly skin = new THREE.Color();
  /** Burnt black. */
  private charred = false;
  hp: number;
  /** Full health. */
  readonly most: number;
  /** Seconds left of being slowed by cold. */
  chill = 0;
  /** Has passed the ionizer, which slows it for good. */
  ionized = false;
  readonly position = this.root.position;
  private lane: number;
  private pace: number;
  private gait = rnd(0, 6);
  private limp = rnd(0.2, 0.8);
  private reach = [rnd(-1.65, -1.2), rnd(-1.65, -1.2)];
  private tilt = rnd(-0.45, 0.45);
  // Set when down.
  private down = 0;
  private flash = 0;
  private from = { x: 0, z: 0, yaw: 0 };
  private push = new THREE.Vector2();
  private hop = 0;

  constructor(private speed: number, readonly kind: ZombieKind, hp = KINDS[kind].hp) {
    this.hp = this.most = hp;
    // Managers are always angry.
    this.face = kind === 'boss' ? 0 : Math.floor(rnd(0, FACES.length));
    this.pace = KINDS[kind].pace * rnd(0.85, 1.15);
    this.wear(kind);
    if (kind === 'radiated') this.limp = 0;
    this.root.rotation.order = 'YXZ';
    const tall = rnd(0.88, 1), wide = rnd(0.88, 1.1);
    this.root.scale.set(wide, tall, wide);
    // Wide rather than tall, to fit under the hanging FOUPs.
    if (kind === 'plasma') this.root.scale.set(1.4, 1.02, 1.35);
    if (kind === 'boss') {
      // Down the middle, where it is clear of the carriers.
      this.root.scale.setScalar(BOSS_SIZE);
      this.pace = 1;
      this.limp = 0.3;
      this.lane = 0.01;
      this.position.set(0, 0, -105);
      this.root.rotation.y = 0;
      return;
    }
    const side = Math.random() < 0.5 ? -1 : 1;
    this.lane = side * rnd(1, 8);
    // They come out through the tool line at the side, so nobody pops into view.
    this.position.set(side * 12.8, 0, rnd(-105, -75));
    this.root.rotation.y = (-side * Math.PI) / 2;
  }
  /** Out from between the tools, where a wafer or a beam can reach. */
  get exposed() { return Math.abs(this.position.x) < HALF_WIDTH - 0.4; }
  get distance() { return Math.hypot(this.position.x, this.position.z); }
  get girth() { return this.kind === 'boss' ? 2.1 : this.kind === 'plasma' ? 1.4 : 1; }
  /** Close enough to grab the robot. */
  get arrived() { return this.distance < REACH + (this.kind === 'boss' ? 1.2 : 0); }
  private wear(kind: ZombieKind) {
    this.suit.setRGB(...TINT[kind].suit).multiplyScalar(rnd(0.88, 1.05));
    this.skin.set(TINT[kind].skin).offsetHSL(rnd(-0.025, 0.025), 0, rnd(-0.05, 0.03));
    this.glow.set(KINDS[kind].color);
  }
  /** For a boss: moves on to its next hazard when it has lost another third of its health. */
  nextStage() {
    const stage = Math.min(2, Math.floor((1 - this.hp / this.most) * 3));
    if (this.kind !== 'boss' || stage <= this.stage) return false;
    this.stage = stage;
    this.wear(BOSS_STAGES[stage]);
    this.position.z -= 5;
    return true;
  }
  get gone() { return this.down > LIE_TIME + SINK_TIME; }

  /** Survives a blow: pushed back and lit up for a moment. */
  stagger() {
    this.flash = 0.18;
    this.position.z -= this.kind === 'boss' ? 0.2 : 1.6;
  }

  /** dir is the horizontal direction of the blow. */
  fell(dir: THREE.Vector2, cause: Cause) {
    this.from = { x: this.position.x, z: this.position.z, yaw: this.root.rotation.y };
    this.push.copy(dir).normalize();
    this.hop = cause === 'blast' ? rnd(2.5, 4.5) : 0;
    if (cause === 'laser' || cause === 'blast') this.charred = true;
    if (cause === 'xray' || cause === 'litho' || cause === 'guard' || cause === 'killall') this.flash = 0.5;
  }

  walk(dt: number) {
    const p = this.position;
    this.flash = Math.max(0, this.flash - dt);
    if (this.chill > 0) {
      this.chill -= dt;
      dt *= this.kind === 'boss' ? CHILL.bossPace : CHILL.pace;
    }
    if (this.ionized) dt *= this.kind === 'boss' ? IONIZER.bossPace : IONIZER.pace;
    // First out to the lane, then straight for the robot.
    const entering = Math.abs(p.x) > Math.abs(this.lane);
    let yaw = entering ? Math.atan2(-Math.sign(p.x), 0.6) : Math.atan2(-p.x, -p.z);
    if (this.kind === 'shocked' && !entering && this.distance > 14) yaw += Math.sin(this.clock * 3.2) * 0.95;
    this.clock += dt;
    this.gait += (dt * this.speed * this.pace * 1.35) / (this.kind === 'boss' ? BOSS_SIZE * 0.7 : 1);
    // Lurches: quick on the good leg, slow on the bad one.
    const lurch = 1 + Math.sin(this.gait) * this.limp * 0.7;
    const step = this.speed * this.pace * lurch * dt;
    if (this.distance > REACH - 0.4 + (this.kind === 'boss' ? 1.2 : 0)) {
      p.x += Math.sin(yaw) * step;
      p.z += Math.cos(yaw) * step;
    }
    const sway = Math.sin(this.gait);
    this.root.rotation.y += turn(this.root.rotation.y, yaw + sway * 0.16) * (1 - Math.exp(-6 * dt));
    this.torso.rotation.set(0.24 + Math.abs(sway) * 0.06, 0, sway * 0.11);
    this.seat();
    this.head.rotation.set(0.1 + Math.sin(this.gait * 0.7) * 0.12, Math.sin(this.gait * 0.4) * 0.2, this.tilt * 0.8 + sway * 0.16);
    for (const i of [0, 1]) {
      const swing = Math.sin(this.gait + i * Math.PI);
      const lift = Math.max(0, Math.cos(this.gait + i * Math.PI)) * (i ? 1 - this.limp * 0.8 : 1);
      this.legs[i].rotation.x = -swing * 0.38 - lift * 0.12;
      this.shins[i].rotation.x = 0.08 + lift * 0.6;
      this.arms[i].rotation.set(this.reach[i] + swing * 0.1, 0, (i ? -1 : 1) * 0.08);
      this.fores[i].rotation.x = -0.18 + Math.sin(this.gait * 1.3 + i * 2) * 0.14;
    }
    // Chews on what it is about to eat.
    this.jaw.rotation.x = 0.22 + Math.sin(this.gait * 1.7) * 0.2;
    // Bouncy, like a cartoon.
    p.y = Math.abs(Math.cos(this.gait)) * 0.16;
  }

  /** Keeps the torso on the legs: it is modelled from the floor up, but has to bend at the hips. */
  private seat() {
    this.torso.position.set(0, -HIP, 0).applyEuler(this.torso.rotation).y += HIP;
  }

  /** Falls backwards, twitches, then sinks away. */
  lie(dt: number) {
    this.down += dt;
    this.flash = Math.max(0, this.flash - dt);
    const size = this.root.scale.y, time = this.kind === 'boss' ? 1.3 : this.hop ? 0.8 : FALL_TIME;
    const k = Math.min(1, this.down / time), e = k * k, r = this.root;
    const slide = this.hop || 1;
    r.rotation.y = this.from.yaw + turn(this.from.yaw, Math.atan2(-this.push.x, -this.push.y)) * Math.min(1, k * 1.6);
    r.rotation.x = (-Math.PI / 2) * e;
    const x = this.from.x + this.push.x * slide * k;
    const sunk = Math.max(0, this.down - LIE_TIME) / SINK_TIME;
    r.position.set(
      Math.abs(this.from.x) < HALF_WIDTH ? clamp(x, 1 - HALF_WIDTH, HALF_WIDTH - 1) : x,
      LIE_Y * size * e + this.hop * 4 * k * (1 - k) - sunk * 2 * size,
      this.from.z + this.push.y * slide * k,
    );
    const twitch = this.down < 3 ? Math.max(0, Math.sin(this.down * 9)) * (1 - this.down / 3) : 0;
    const pose = (o: THREE.Object3D, rx: number, y = 0, z = 0) => {
      const f = 1 - Math.exp(-7 * dt);
      o.rotation.set(lerp(o.rotation.x, rx, f), lerp(o.rotation.y, y, f), lerp(o.rotation.z, z, f));
    };
    pose(this.torso, 0);
    this.seat();
    pose(this.head, 0.1, this.tilt * 1.5);
    pose(this.jaw, 0.5);
    pose(this.legs[0], 0.05, 0, -0.16);
    pose(this.shins[0], 0.06);
    pose(this.legs[1], -0.7 - twitch * 0.3, 0, 0.1);
    pose(this.shins[1], 1.3);
    pose(this.arms[0], -0.1 - twitch * 0.5, 0, -1.25);
    pose(this.arms[1], -0.1, 0, 1.6);
    for (const f of this.fores) pose(f, -0.3 - twitch * 0.5);
  }
  /** Tint over the whole zombie for this frame. */
  tint(out: THREE.Color) {
    if (this.flash > 0) return out.setRGB(2.5, 3, 3.5);
    if (this.chill > 0) return out.setRGB(0.35, 0.8, 1.5);
    out.copy(WHITE);
    if (this.ionized) out.lerp(ION, 0.45);
    return this.charred ? out.multiplyScalar(0.2) : out;
  }
  /** Size of the light around it; flickers for the electric ones. */
  get aura() {
    const beat = this.kind === 'shocked' ? 0.75 + 0.35 * Math.sin(this.clock * 13) : 1 + 0.12 * Math.sin(this.clock * 4);
    return (this.kind === 'boss' ? 8 : this.kind === 'plasma' ? 4 : 3.2) * beat;
  }
  updateMatrix() { this.root.updateMatrixWorld(true); }
}

/** The horde. */
export class Zombies {
  readonly root = new THREE.Group();
  walking: Zombie[] = [];
  private bodies: Zombie[] = [];
  /** One batch per moving part. */
  private parts = [suit.torso, headGeo, jawGeo, suit.upperArm, foreGeo, thighGeo, shinGeo].map((geo, i) => this.batch(geo, toon, CAP * (i > 2 ? 2 : 1), true));
  /** What only some of them have. Eyes keep their colour whatever happens to the rest. */
  private worn = [
    ...FACES.flatMap(({ eyes, lids }, i) => {
      const has = (z: Zombie) => z.face === i;
      return [{ has, on: 'head', plain: true, batch: this.batch(eyes, lit, CAP, false) }, { has, on: 'head', plain: false, batch: this.batch(lids, toon, CAP, true, false) }];
    }),
    ...EXTRAS.map((geo, i) => ({ has: (z: Zombie) => z.kind === 'walker' && z.extra === i, on: 'head', plain: false, batch: this.batch(geo, toon, CAP, true, false) })),
    ...GEAR.map(({ kind, on, geo, glows }) => ({ has: (z: Zombie) => z.kind === kind, on, plain: true, batch: this.batch(geo, glows ? lit : toon, kind === 'boss' ? 4 : CAP, !glows) })),
  ];
  private halos: THREE.InstancedMesh;

  constructor() {
    this.halos = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      map: haloTexture(), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false,
    }), CAP);
    this.halos.frustumCulled = false;
    this.halos.count = 0;
    this.halos.setColorAt(0, new THREE.Color());
    this.root.add(this.halos);
  }

  /** An instanced mesh, with an ink outline that shares its instances. */
  private batch(geo: THREE.BufferGeometry, material: THREE.Material, most: number, outlined: boolean, shadow = outlined) {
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
      this.root.add(o);
    }
    m.castShadow = shadow;
    return { m, outline, dyes };
  }

  /** Returns false when the floor is full; try again later. */
  spawn(speed: number, kind: ZombieKind, at?: THREE.Vector3) {
    if (this.walking.length >= CAP - MAX_BODIES) return false;
    const z = new Zombie(speed, kind);
    if (at) z.position.copy(at);
    this.walking.push(z);
    return true;
  }
  spawnBoss(speed: number, hp: number) {
    const z = new Zombie(speed, 'boss', hp);
    this.walking.push(z);
    return z;
  }
  clear() { this.walking = []; this.bodies = []; }

  /** The zombie a wafer at p is touching, apart from those in skip. */
  touching(p: THREE.Vector3, skip: Set<Zombie>) {
    if (p.y > HEIGHT) return undefined;
    return this.walking.find((z) => z.exposed && !skip.has(z)
      && Math.hypot(z.position.x - p.x, z.position.z - p.z) < HIT_R * z.girth);
  }
  drop(z: Zombie, dir: THREE.Vector2, cause: Cause) {
    this.walking = this.walking.filter((o) => o !== z);
    z.fell(dir, cause);
    this.bodies.push(z);
    if (this.bodies.length > MAX_BODIES) this.bodies.shift();
  }

  update(dt: number) {
    for (const z of this.walking) z.walk(dt);
    // Shoulder each other aside instead of merging.
    for (const a of this.walking) for (const b of this.walking) {
      if (a === b || a.kind === 'boss') continue;
      const dx = a.position.x - b.position.x, dz = a.position.z - b.position.z, d = Math.hypot(dx, dz);
      const room = b.kind === 'boss' ? 3.2 : 1.8;
      if (d > 0.001 && d < room) {
        const s = ((room - d) / d) * Math.min(1, 3 * dt);
        a.position.x += dx * s;
        a.position.z += dz * s;
      }
    }
    for (const z of this.bodies) z.lie(dt);
    this.bodies = this.bodies.filter((z) => !z.gone);
    this.draw();
  }

  private draw() {
    const all = [...this.walking, ...this.bodies];
    for (const z of all) z.updateMatrix();
    const c = new THREE.Color();
    const fill = ({ m, outline, dyes }: ReturnType<Zombies['batch']>, put: (add: (z: Zombie, at: THREE.Matrix4, color: THREE.Color) => void) => void) => {
      let n = 0;
      put((z, at, color) => {
        m.setMatrixAt(n, at);
        m.setColorAt(n, color);
        z.suit.toArray(dyes.dyeSuit.array, n * 3);
        z.skin.toArray(dyes.dyeSkin.array, n * 3);
        z.glow.toArray(dyes.dyeGlow.array, n * 3);
        n++;
      });
      const had = m.count;
      m.count = n;
      if (outline) outline.count = n;
      if (!n && !had) return;
      for (const a of [m.instanceMatrix, m.instanceColor!, ...Object.values(dyes)]) a.needsUpdate = true;
    };
    this.parts.forEach((batch, i) => fill(batch, (add) => {
      for (const z of all) for (const j of z.joints[i]) add(z, j.matrixWorld, z.tint(c));
    }));
    for (const { has, on, plain, batch } of this.worn) fill(batch, (add) => {
      for (const z of all) if (has(z)) add(z, on === 'head' ? z.headMatrix : z.torsoMatrix, plain ? WHITE : z.tint(c));
    });
    const at = new THREE.Matrix4(), halos = this.halos;
    let n = 0;
    for (const z of this.walking) {
      if (z.kind === 'walker') continue;
      halos.setMatrixAt(n, at.makeScale(z.aura, 1, z.aura).setPosition(z.position.x, 0.05, z.position.z));
      halos.setColorAt(n++, z.glow);
    }
    halos.count = n;
    halos.instanceMatrix.needsUpdate = halos.instanceColor!.needsUpdate = true;
  }
}
