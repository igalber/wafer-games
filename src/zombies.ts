import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHILL, ENTRY, IONIZER, KINDS, RAID, type Way, type ZombieKind } from './balance';
import { CEILING, HALF_WIDTH } from './fab';
import { Hatches } from './hatch';
import { ARM, ball, bead, BLACK, eye, HEIGHT, HIP, hood, joint, LEG, makeSuit, part, pill, SHOULDER, turn } from './suit';
import { dyedLit, dyedToon, fill, FOLD, makeBatch, SKIN, SORE, SUIT, WHITE } from './figure';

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
/** Heading from a to b: 0 is down the corridor (-Z), positive is to the right. */
export const bearing = (a: THREE.Vector3, b: THREE.Vector3) => Math.atan2(b.x - a.x, a.z - b.z);

/* ---------- Model. Faces +Z with the feet at the origin; drawn by instancing. Cartoon style: big heads, hands and boots, flat shades, ink outline ---------- */

const PLASTER = 0xe9a877, DUCK = 0xffd21f, BONE = 0xfff0c8, SEAM = 0x93a59c, BOOT = 0x4d5f6a;
/** Head geometry is modelled small; the joints stay where they are. */
const HEAD = 1.55;
const headPart = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts).scale(HEAD, HEAD, HEAD);

const suit = makeSuit({ seam: SEAM, boot: BOOT, sole: 0x262e36 }, [
  // Hunched back.
  part(ball(0.44), SUIT, 0, 3.5, -0.2, 1.15, 0.9, 0.8),
  // Two plasters, crossed.
  ...[0.75, -0.75].map((a) => part(pill(0.085, 0.36).scale(1, 1, 0.45).rotateZ(a), PLASTER, 0.27, 2.88, 0.41)),
  part(new THREE.BoxGeometry(0.15, 0.15, 0.05).rotateZ(0.75), 0xfbe3c8, 0.27, 2.88, 0.44),
  // A patch with stitches.
  part(new THREE.BoxGeometry(0.34, 0.3, 0.06).rotateZ(0.2).rotateY(-0.3), FOLD, -0.26, 3.12, 0.38),
  ...[-0.13, 0, 0.13].map((x) => part(new THREE.BoxGeometry(0.03, 0.11, 0.04), BLACK, -0.29 + x, 3.28 + x * 0.2, 0.41 + x * 0.3)),
]);

/** Teeth in an arc around the mouth: angle, length. down is -1 for the upper row. */
const teeth = (row: [number, number][], y: number, down: number, r: number) => row.map(([a, h]) =>
  part(new THREE.CylinderGeometry(down > 0 ? 0.022 : 0.045, down > 0 ? 0.045 : 0.022, h, 5), BONE, Math.sin(a) * r, y + (down * h) / 2, 0.13 + Math.cos(a) * r));
/** Hood with a rim around the face, sagging cheeks, nose holes and the upper half of the mouth. */
const headGeo = headPart([
  ...hood(SEAM),
  part(ball(0.3), SUIT, 0, 0.12, -0.12, 1.15, 0.9, 0.95),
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
  // Cross-eyed, and surprised about it.
  { eyes: [...eye(-0.16, 0.46, 0.35, 0.2, 0.55, -0.1), ...eye(0.19, 0.44, 0.37, 0.145, -0.6, 0.05)], lids: [...lid(-0.16, 0.46, 0.35, 0.2, -0.45, 0.15), ...lid(0.19, 0.44, 0.37, 0.145, -0.4, -0.25)] },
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
const hardHat = (color: number, ridge: number) => [
  part(new THREE.SphereGeometry(0.76, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), color, 0, 0.94, -0.05),
  part(new THREE.CylinderGeometry(0.86, 0.92, 0.09, 26), color, 0, 0.96, 0.02),
  part(new THREE.BoxGeometry(0.16, 0.14, 1.3), ridge, 0, 1.66, -0.05),
];
const tie = (color: number) => [
  part(new THREE.BoxGeometry(0.2, 0.16, 0.1), color, 0, 3.72, 0.44),
  part(new THREE.ConeGeometry(0.2, 1.1, 4).rotateY(Math.PI / 4), color, 0, 3.15, 0.46, 1, 1, 0.3),
];
const badge = (color: number) => [part(new THREE.BoxGeometry(0.28, 0.36, 0.05), 0xffffff, 0.4, 3.1, 0.42), part(new THREE.BoxGeometry(0.2, 0.12, 0.05), color, 0.4, 3.18, 0.45)];
/** What each hazard puts on them. Glowing pieces ignore the light in the fab. looks: only for the bosses at these places in BOSSES. */
const GEAR: { kind: ZombieKind; looks?: number[]; on: 'head' | 'torso' | 'hand'; geo: THREE.BufferGeometry; glows: boolean }[] = [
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
  // A traffic cone for a hat, and a mallet long enough for the ionizer under the ceiling.
  { kind: 'saboteur', on: 'head', glows: false, geo: mergeGeometries([
    part(new THREE.BoxGeometry(1.5, 0.12, 1.5), 0xff5a14, 0, 0.98, -0.05), part(new THREE.CylinderGeometry(0.12, 0.62, 1.7, 16), 0xff5a14, 0, 1.85, -0.05),
    ...[[1.5, 0.52, 0.42], [2.05, 0.36, 0.27]].map(([y, low, high]) => part(new THREE.CylinderGeometry(high, low, 0.3, 16), 0xffffff, 0, y, -0.05)),
  ]) },
  { kind: 'saboteur', on: 'torso', glows: false, geo: mergeGeometries([-1, 1].flatMap((s) => [
    part(new THREE.BoxGeometry(0.17, 1.35, 0.06), 0xfff27a, s * 0.3, 3.15, 0.46), part(new THREE.BoxGeometry(0.17, 0.5, 0.06), 0x10161c, s * 0.3, 3.15, 0.47),
  ])) },
  { kind: 'saboteur', on: 'hand', glows: false, geo: mergeGeometries([
    part(new THREE.CylinderGeometry(0.1, 0.12, 5.4, 8).rotateX(Math.PI / 2), 0xc98a4b, 0, -ARM - 0.1, 2.1),
    part(new THREE.CylinderGeometry(0.62, 0.62, 1.7, 16), 0xe8262f, 0, -ARM - 0.1, 4.9),
    ...[-0.86, 0.86].map((y) => part(new THREE.CylinderGeometry(0.7, 0.7, 0.26, 16), 0xffc93a, 0, -ARM - 0.1 + y, 4.9)),
  ]) },
  // Management.
  { kind: 'boss', looks: [1, 4, 5], on: 'head', glows: false, geo: mergeGeometries(hardHat(0xffc21f, 0xe09a00)) },
  { kind: 'boss', looks: [1, 4, 5], on: 'torso', glows: false, geo: mergeGeometries([...tie(0xd01830), ...badge(0x2f7fd0)]) },
  // The Tool Owner: a blue hard hat with a lamp, a tool belt, and a wrench over the shoulder.
  { kind: 'boss', looks: [0], on: 'head', glows: false, geo: mergeGeometries([
    ...hardHat(0x2f7fd0, 0x1c5590),
    part(new THREE.CylinderGeometry(0.2, 0.24, 0.2, 14).rotateX(Math.PI / 2), 0x2b343d, 0, 1.24, 0.72), part(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 14).rotateX(Math.PI / 2), 0xfff3b0, 0, 1.24, 0.83),
  ]) },
  { kind: 'boss', looks: [0], on: 'torso', glows: false, geo: mergeGeometries([
    part(new THREE.CylinderGeometry(0.66, 0.66, 0.22, 18), 0x8a5a2b, 0, 2.5, 0, 1, 1, 0.8), part(new THREE.BoxGeometry(0.26, 0.24, 0.08), 0xffc93a, 0, 2.5, 0.54),
    ...[-0.42, 0.42].map((x) => part(new THREE.BoxGeometry(0.3, 0.36, 0.2), 0x6b431d, x, 2.36, 0.46)),
    ...[[-0.45, 0xff4a4a], [0.38, 0xffc93a]].map(([x, color]) => part(pill(0.06, 0.24), color, x, 2.66, 0.48)),
    ...[
      new THREE.BoxGeometry(0.2, 2.3, 0.12), new THREE.TorusGeometry(0.24, 0.1, 6, 14).translate(0, -1.25, 0),
      new THREE.TorusGeometry(0.32, 0.13, 6, 14, Math.PI * 1.5).rotateZ(Math.PI * 0.75).translate(0, 1.4, 0),
    ].map((g) => part(g.rotateZ(-0.62), 0xc6d0d6, 0.15, 3.55, -0.68)),
    ...badge(0xff8a1f),
  ]) },
  // The Line Manager: a headset, and a stopwatch around the neck.
  { kind: 'boss', looks: [2], on: 'head', glows: false, geo: mergeGeometries([
    part(new THREE.TorusGeometry(0.78, 0.075, 6, 20, Math.PI), 0x2b343d, 0, 0.6, -0.05),
    ...[-1, 1].flatMap((s) => [part(new THREE.CylinderGeometry(0.28, 0.28, 0.2, 16).rotateZ(Math.PI / 2), 0x2b343d, s * 0.78, 0.55, -0.05), part(new THREE.CylinderGeometry(0.19, 0.19, 0.06, 14).rotateZ(Math.PI / 2), 0x5dff9b, s * 0.9, 0.55, -0.05)]),
    part(pill(0.035, 0.75).rotateX(Math.PI / 2 - 0.25).rotateY(0.35), 0x2b343d, -0.66, 0.26, 0.38), part(ball(0.11), 0xff4a4a, -0.5, 0.15, 0.82),
  ]) },
  { kind: 'boss', looks: [2], on: 'torso', glows: false, geo: mergeGeometries([
    ...[-1, 1].map((s) => part(new THREE.BoxGeometry(0.07, 1, 0.05).rotateZ(s * 0.32), 0xffc93a, s * 0.17, 3.38, 0.47)),
    part(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 20).rotateX(Math.PI / 2), 0xffc93a, 0, 2.78, 0.52), part(new THREE.CylinderGeometry(0.27, 0.27, 0.04, 20).rotateX(Math.PI / 2), 0xffffff, 0, 2.78, 0.59),
    part(new THREE.BoxGeometry(0.05, 0.22, 0.03), 0xd01830, 0.05, 2.86, 0.62, 1, 1, 1), part(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 8), 0xffc93a, 0, 3.17, 0.52),
  ]) },
  // The Fab Manager: a top hat, sunglasses, a golden tie and shoulder boards.
  { kind: 'boss', looks: [3], on: 'head', glows: false, geo: mergeGeometries([
    part(new THREE.CylinderGeometry(0.98, 0.98, 0.09, 26), 0x6a4fc0, 0, 1.08, -0.05), part(new THREE.CylinderGeometry(0.72, 0.62, 0.95, 22), 0x6a4fc0, 0, 1.55, -0.05),
    part(new THREE.CylinderGeometry(0.655, 0.645, 0.2, 22), 0xffc93a, 0, 1.24, -0.05),
    ...[-0.28, 0.28].map((x) => part(new THREE.CylinderGeometry(0.29, 0.25, 0.08, 14).rotateX(Math.PI / 2), 0x10161c, x, 0.7, 0.9)),
    part(new THREE.BoxGeometry(0.2, 0.07, 0.07), 0xffc93a, 0, 0.76, 0.93), ...[-1, 1].map((s) => part(new THREE.BoxGeometry(0.05, 0.07, 0.9), 0xffc93a, s * 0.6, 0.76, 0.45)),
  ]) },
  { kind: 'boss', looks: [3], on: 'torso', glows: false, geo: mergeGeometries([
    ...tie(0xffc93a), ...badge(0xd01830),
    ...[-1, 1].flatMap((s) => [part(new THREE.BoxGeometry(0.5, 0.1, 0.5).rotateZ(-s * 0.25), 0xffc93a, s * 0.62, 3.92, 0), ...[-0.15, 0, 0.15].map((z) => part(pill(0.045, 0.16), 0xe09a00, s * 0.88, 3.74, z))]),
    ...[0xd01830, 0x2f7fd0, 0x5dff9b].map((color, i) => part(new THREE.BoxGeometry(0.13, 0.12, 0.05), color, -0.5 + i * 0.15, 3.3, 0.42)),
  ]) },
];
/** What those who take one more hit wear until that hit: a white hard hat with a red band, so nobody takes it for that of a boss. */
const TOUGH = mergeGeometries([
  ...hardHat(0xffffff, 0xe8262f),
  part(new THREE.CylinderGeometry(0.775, 0.785, 0.13, 26, 1, true), 0xe8262f, 0, 1.08, -0.05),
]);
/** The same for a saboteur, small, on top of the traffic cone. */
const TOUGH_ON_CONE = TOUGH.clone().scale(0.6, 0.6, 0.6).translate(0, 1.75, 0);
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
  // A rubber duck, as every engineer needs one to talk to.
  [
    part(ball(0.2), DUCK, 0, 0.93, 0, 1.05, 0.75, 1.25), part(ball(0.135), DUCK, 0, 1.15, 0.13),
    part(new THREE.ConeGeometry(0.08, 0.2, 5).rotateX(-0.9), DUCK, 0, 1.0, -0.26),
    part(ball(0.07), 0xff8a1f, 0, 1.12, 0.28, 1.2, 0.5, 1.1),
    ...[-1, 1].flatMap((x) => [part(bead(0.028), BLACK, x * 0.065, 1.19, 0.235), part(ball(0.1), 0xf0b400, x * 0.19, 0.95, -0.02, 0.5, 0.8, 1.4)]),
  ],
].map(headPart);

type Shade = [number, number, number];
/** Suit and skin of each kind. */
const TINT: Record<ZombieKind, { suit: Shade; skin: number }> = {
  walker: { suit: [1, 1, 0.96], skin: 0x9ccf6a }, toxic: { suit: [0.62, 0.95, 0.45], skin: 0xb6dc48 }, radiated: { suit: [1, 0.8, 0.25], skin: 0xd6d85a },
  frozen: { suit: [0.6, 0.85, 1.05], skin: 0x7fbfe0 }, plasma: { suit: [0.6, 0.34, 0.9], skin: 0xe58ad0 }, shocked: { suit: [0.35, 0.52, 1], skin: 0x8fdcc8 },
  saboteur: { suit: [1, 0.42, 0.1], skin: 0x9ccf6a },
  boss: { suit: [0.5, 0.13, 0.14], skin: 0x8fc45a },
};
/** Hazards a boss goes through as it loses health. */
const BOSS_STAGES: ZombieKind[] = ['boss', 'toxic', 'plasma'];
const BOSS_SIZE = 1.85;
/** Suits of the bosses, in the order of BOSSES, before a hazard changes them. */
const BOSS_SUITS: Shade[] = [[0.95, 0.42, 0.1], TINT.boss.suit, [0.1, 0.42, 0.3], [0.24, 0.17, 0.4], TINT.boss.suit, TINT.boss.suit];
/** Tint of the ionized ones. */
const ION = new THREE.Color(0.75, 0.5, 1.6);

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

/** What dropped a zombie: decides how the body flies and looks. */
export type Cause = 'wafer' | 'headshot' | 'blast' | 'laser' | 'xray' | 'litho' | 'guard' | 'killall' | 'oht';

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
  /** Where to aim for the head: no higher than a wafer still hits. */
  get crown() { return Math.min(this.head.matrixWorld.elements[13] + 0.5, this.lift + HEIGHT - 0.3); }
  /** Whether something at this height hits the head rather than the body. */
  headAt(y: number) { return y >= this.head.matrixWorld.elements[13] - CHIN * this.root.scale.y; }
  get torsoMatrix() { return this.torso.matrixWorld; }
  /** The right forearm, for what the hand holds. */
  get handMatrix() { return this.fores[1].matrixWorld; }
  /** Which of FACES and EXTRAS it has. */
  readonly face: number;
  readonly extra = Math.floor(rnd(0, EXTRAS.length));
  /** Colour of its glow and goo. */
  readonly glow = new THREE.Color();
  private stage = 0;
  /** When strolling: 0 while it walks, 1 while it stands. */
  private still = 0;
  private clock = rnd(0, 9);
  readonly suit = new THREE.Color();
  readonly skin = new THREE.Color();
  /** Burnt black. */
  private charred = false;
  hp: number;
  /** Full health. */
  readonly most: number;
  /** Has the hard hat that takes its first hit; see `tough` in NODES. */
  get hatted() { return this.kind !== 'boss' && this.hp > KINDS[this.kind].hp; }
  /** Seconds left of being slowed by cold. */
  chill = 0;
  /** Seconds left of standing still, after an EMO. */
  halt = 0;
  /** Has passed the ionizer, which slows it for good. */
  ionized = false;
  /** Wants to break the ionizer before it goes for the robot. The ionizer ends it, once it is out of service. */
  raiding: boolean;
  /** Seconds it has hammered at the ionizer, and whether a blow landed just now. */
  hammered = 0;
  blow = false;
  readonly position = this.root.position;
  /** Seconds since it began to come in through the floor or the ceiling. */
  private entry = 0;
  /** How far above the floor, or below it, it is on its way in. */
  private lift = 0;
  private tall = 1;
  private lane: number;
  private pace: number;
  private gait = rnd(0, 6);
  private limp = rnd(0.2, 0.8);
  private reach = [rnd(-1.65, -1.2), rnd(-1.65, -1.2)];
  private tilt = rnd(-0.45, 0.45);
  // Set when down.
  private down = 0;
  private flash = 0;
  private from = { x: 0, y: 0, z: 0, yaw: 0 };
  private push = new THREE.Vector2();
  private hop = 0;

  /** way: comes in behind the ionizer, which then never slows it. look: which of BOSSES it is. */
  constructor(private speed: number, readonly kind: ZombieKind, hp = KINDS[kind].hp, readonly way: Way | null = null, readonly look = 0) {
    this.hp = this.most = hp;
    this.raiding = kind === 'saboteur';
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
    if (way) {
      this.tall = this.root.scale.y;
      this.lane = rnd(-4, 4);
      this.position.set(this.lane, 0, rnd(ENTRY[way].from, ENTRY[way].to));
      this.lane = HALF_WIDTH; // Straight for the robot.
      this.enter(0);
      return;
    }
    const side = Math.random() < 0.5 ? -1 : 1;
    this.lane = side * rnd(1, 8);
    // They come out through the tool line at the side, so nobody pops into view.
    this.position.set(side * 12.8, 0, rnd(-105, -75));
    this.root.rotation.y = (-side * Math.PI) / 2;
  }
  /** Out from between the tools, where a wafer or a beam can reach. */
  get exposed() { return Math.abs(this.position.x) < HALF_WIDTH - 0.4 && this.lift > -HEIGHT * 0.7 && this.lift < HEIGHT; }
  /** Still on its way in through the floor or the ceiling. */
  get entering() { return !!this.way && this.entry < ENTRY[this.way].time; }
  /** The same, from 0 to 1. */
  get entered() { return this.way ? Math.min(1, this.entry / ENTRY[this.way].time) : 1; }
  /** Whether something at this height can hit it. */
  spans(y: number) { return y >= this.lift - 1 && y <= this.lift + HEIGHT; }
  /** Has reached the ionizer and hammers at it. */
  get hammering() { return this.raiding && this.position.z >= IONIZER.line - RAID.stand; }
  get distance() { return Math.hypot(this.position.x, this.position.z); }
  get girth() { return this.kind === 'boss' ? 2.1 : this.kind === 'plasma' ? 1.4 : 1; }
  /** Close enough to grab the robot. */
  get arrived() { return this.distance < REACH + (this.kind === 'boss' ? 1.2 : 0); }
  private wear(kind: ZombieKind) {
    this.suit.setRGB(...(kind === 'boss' ? BOSS_SUITS[this.look] : TINT[kind].suit)).multiplyScalar(rnd(0.88, 1.05));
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
    this.from = { x: this.position.x, y: this.position.y, z: this.position.z, yaw: this.root.rotation.y };
    if (this.entering) this.root.scale.y = this.tall;
    this.push.copy(dir).normalize();
    this.hop = cause === 'blast' ? rnd(2.5, 4.5) : 0;
    if (cause === 'laser' || cause === 'blast') this.charred = true;
    if (cause === 'xray' || cause === 'litho' || cause === 'guard' || cause === 'killall') this.flash = 0.5;
  }

  /** How fast it comes nearer now, in units per second. */
  get approach() {
    if (this.entering || this.hammering || this.halt > 0) return 0;
    const boss = this.kind === 'boss';
    return this.speed * this.pace * (this.chill > 0 ? (boss ? CHILL.bossPace : CHILL.pace) : 1) * (this.ionized ? (boss ? IONIZER.bossPace : IONIZER.pace) : 1);
  }
  walk(dt: number) {
    const p = this.position;
    this.flash = Math.max(0, this.flash - dt);
    this.blow = false;
    if (this.halt > 0) {
      this.halt -= dt;
      this.chill = Math.max(0, this.chill - dt);
      return;
    }
    if (this.chill > 0) {
      this.chill -= dt;
      dt *= this.kind === 'boss' ? CHILL.bossPace : CHILL.pace;
    }
    if (this.ionized) dt *= this.kind === 'boss' ? IONIZER.bossPace : IONIZER.pace;
    if (this.entering) {
      this.enter(dt);
      return;
    }
    if (this.hammering) {
      this.hammer(dt);
      return;
    }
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
    this.step(dt, yaw);
  }

  /** Winds up, jumps and strikes the bar under the ceiling. Cold makes it slower too, which leaves more time to stop it. */
  private hammer(dt: number) {
    const before = Math.floor(this.hammered / RAID.blow + 1e-6);
    this.hammered += dt;
    this.clock += dt;
    this.blow = Math.floor(this.hammered / RAID.blow + 1e-6) > before;
    this.gait += dt * 5;
    this.position.z = IONIZER.line - RAID.stand; // Stays there, however others push.
    this.step(dt, 0);
    const k = (this.hammered / RAID.blow) % 1, back = clamp(k / 0.3, 0, 1), up = clamp((k - 0.75) / 0.25, 0, 1);
    this.position.y = k < 0.2 ? 1.3 * (1 - (k / 0.2) ** 2) : 1.3 * Math.sin((up * Math.PI) / 2);
    for (const a of this.arms) a.rotation.x = lerp(lerp(-1.3, -2.5, back), -1.3, up * up);
    for (const f of this.fores) f.rotation.x = -0.1;
  }

  /** Climbs out of the floor, claws first, or waits over the ceiling, drops and lands with a squash. */
  private enter(dt: number) {
    this.entry += dt;
    this.clock += dt;
    this.gait += dt * 9;
    const k = this.entered, p = this.position;
    this.step(dt, Math.atan2(-p.x, -p.z));
    let up: number;
    if (this.way === 'floor') {
      up = 1 - clamp((k - 0.7) / 0.3, 0, 1);
      this.lift = -(HEIGHT + 0.6) * (1 - k) ** 1.6;
    } else {
      const fall = clamp((k - 0.6) / 0.25, 0, 1), land = clamp((k - 0.85) / 0.15, 0, 1);
      up = 1 - land;
      this.lift = (CEILING + 0.3) * (1 - fall * fall);
      this.root.scale.y = this.tall * (1 - 0.35 * Math.sin(land * Math.PI));
    }
    for (const a of this.arms) a.rotation.x = lerp(a.rotation.x, -2.9, up);
    if (k === 1) {
      this.lift = 0;
      this.root.scale.y = this.tall;
    }
    p.y = this.lift;
  }

  /** Wanders toward a point on the floor, or stands there and thinks when it has none, turned to face `yaw`. */
  stroll(dt: number, goal: { x: number; z: number } | null, yaw = 0) {
    const p = this.position;
    this.clock += dt;
    this.still = clamp(this.still + (goal ? -dt : dt) * 2.5, 0, 1);
    if (goal) {
      const dx = goal.x - p.x, dz = goal.z - p.z, step = this.speed * this.pace * dt * (1 - this.still);
      const k = Math.min(1, step / Math.max(0.001, Math.hypot(dx, dz)));
      yaw = Math.atan2(dx, dz);
      p.x += dx * k;
      p.z += dz * k;
      this.gait += step * 1.35;
    }
    this.step(dt, yaw);
    if (this.still) this.ponder(this.still * this.still * (3 - 2 * this.still));
  }
  /** Goes over from the walk (k = 0) to standing with a hand at the chin (k = 1). */
  private ponder(k: number) {
    const to = (o: THREE.Object3D, x: number, y = 0, z = 0) => o.rotation.set(lerp(o.rotation.x, x, k), lerp(o.rotation.y, y, k), lerp(o.rotation.z, z, k));
    const breath = Math.sin(this.clock * 1.8) * 0.03;
    to(this.torso, 0.08 + breath);
    this.seat();
    to(this.head, -0.12 + breath, Math.sin(this.clock * 0.7) * 0.25, this.tilt * 0.8);
    to(this.jaw, 0.12);
    for (const i of [0, 1]) {
      to(this.legs[i], 0, 0, i ? 0.07 : -0.07);
      to(this.shins[i], 0.04);
    }
    to(this.arms[0], 0.05 - breath, 0, -0.12);
    to(this.fores[0], -0.25);
    to(this.arms[1], -0.75 + breath, 0, -0.15);
    to(this.fores[1], -1.75 + Math.sin(this.clock * 5) * 0.06, 0, -0.45);
    this.position.y *= 1 - k;
  }

  /** Poses the body for this moment of its walk. */
  private step(dt: number, yaw: number) {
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
    this.position.y = Math.abs(Math.cos(this.gait)) * 0.16;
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
      this.from.y * (1 - e) + LIE_Y * size * e + this.hop * 4 * k * (1 - k) - sunk * 2 * size,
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
    // The mallet comes to lie on the floor too.
    this.fores.forEach((f, i) => pose(f, i && this.kind === 'saboteur' ? 1.5 : -0.3 - twitch * 0.5));
  }
  /** Tint over the whole zombie for this frame. */
  tint(out: THREE.Color) {
    if (this.flash > 0) return out.setRGB(2.5, 3, 3.5);
    if (this.halt > 0) return out.setRGB(1.5, 0.55, 0.5);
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
  /** Those behind the menu (`stroll.ts`), who are after nobody. */
  strolling: Zombie[] = [];
  private bodies: Zombie[] = [];
  /** One batch per moving part. */
  private parts = [suit.torso, headGeo, jawGeo, suit.upperArm, foreGeo, suit.thigh, suit.shin].map((geo, i) => makeBatch(this.root, geo, dyedToon, CAP * (i > 2 ? 2 : 1), true));
  /** What only some of them have. Eyes keep their colour whatever happens to the rest. */
  private worn = [
    ...FACES.flatMap(({ eyes, lids }, i) => {
      const has = (z: Zombie) => z.face === i;
      return [{ has, on: 'head', plain: true, batch: makeBatch(this.root, eyes, dyedLit, CAP, false) }, { has, on: 'head', plain: false, batch: makeBatch(this.root, lids, dyedToon, CAP, true, false) }];
    }),
    ...EXTRAS.map((geo, i) => ({ has: (z: Zombie) => z.kind === 'walker' && z.extra === i && !z.hatted, on: 'head', plain: false, batch: makeBatch(this.root, geo, dyedToon, CAP, true, false) })),
    ...[TOUGH, TOUGH_ON_CONE].map((geo, i) => ({ has: (z: Zombie) => z.hatted && (z.kind === 'saboteur') === !!i, on: 'head', plain: true, batch: makeBatch(this.root, geo, dyedToon, CAP, true) })),
    ...GEAR.map(({ kind, looks, on, geo, glows }) => ({ has: (z: Zombie) => z.kind === kind && (!looks || looks.includes(z.look)), on, plain: true, batch: makeBatch(this.root, geo, glows ? dyedLit : dyedToon, kind === 'boss' ? 4 : CAP, !glows) })),
  ];
  private halos: THREE.InstancedMesh;
  private hatches = new Hatches();

  constructor() {
    this.root.add(this.hatches.root);
    this.halos = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      map: haloTexture(), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false,
    }), CAP);
    this.halos.frustumCulled = false;
    this.halos.count = 0;
    this.halos.setColorAt(0, new THREE.Color());
    this.root.add(this.halos);
  }

  /** Returns null when the floor is full; try again later. tough: the chance that it takes one more hit, and wears a hard hat; see NODES. */
  spawn(speed: number, kind: ZombieKind, at?: THREE.Vector3, way: Way | null = null, tough = 0) {
    if (this.walking.length >= CAP - MAX_BODIES) return null;
    const z = new Zombie(speed, kind, KINDS[kind].hp + (tough && Math.random() < tough ? 1 : 0), way);
    if (at) z.position.copy(at);
    if (way) this.hatches.add(z);
    this.walking.push(z);
    return z;
  }
  spawnBoss(speed: number, hp: number, look = 0) {
    const z = new Zombie(speed, 'boss', hp, null, look);
    this.walking.push(z);
    return z;
  }
  clear() { this.walking = []; this.strolling = []; this.bodies = []; this.hatches.clear(); }

  /** The zombie a wafer at p is touching, apart from those in skip. wide: how much farther than others it reaches. */
  touching(p: THREE.Vector3, skip: Set<Zombie>, wide = 0) {
    return this.walking.find((z) => z.exposed && z.spans(p.y) && !skip.has(z)
      && Math.hypot(z.position.x - p.x, z.position.z - p.z) < HIT_R * z.girth + wide);
  }
  drop(z: Zombie, dir: THREE.Vector2, cause: Cause) {
    this.walking = this.walking.filter((o) => o !== z);
    z.fell(dir, cause);
    this.bodies.push(z);
    if (this.bodies.length > MAX_BODIES) this.bodies.shift();
  }

  update(dt: number) {
    for (const z of this.walking) z.walk(dt);
    // Shoulder each other aside instead of merging. Those stopped by the EMO stay where they are.
    for (const a of this.walking) for (const b of this.walking) {
      if (a === b || a.kind === 'boss' || a.halt > 0 || a.entering || b.entering) continue;
      const dx = a.position.x - b.position.x, dz = a.position.z - b.position.z, d = Math.hypot(dx, dz);
      const room = b.kind === 'boss' ? 3.2 : 1.8;
      if (d > 0.001 && d < room) {
        const s = ((room - d) / d) * Math.min(1, 3 * dt);
        a.position.x += dx * s;
        if (!a.hammering) a.position.z += dz * s;
      }
    }
    for (const z of this.bodies) z.lie(dt);
    this.bodies = this.bodies.filter((z) => !z.gone);
    this.hatches.update(dt);
    this.draw();
  }

  private draw() {
    const all = [...this.walking, ...this.strolling, ...this.bodies];
    for (const z of all) z.updateMatrix();
    const c = new THREE.Color();
    this.parts.forEach((batch, i) => fill(batch, (add) => {
      for (const z of all) for (const j of z.joints[i]) add(z, j.matrixWorld, z.tint(c));
    }));
    for (const { has, on, plain, batch } of this.worn) fill(batch, (add) => {
      for (const z of all) if (has(z)) add(z, on === 'head' ? z.headMatrix : on === 'hand' ? z.handMatrix : z.torsoMatrix, plain ? WHITE : z.tint(c));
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
