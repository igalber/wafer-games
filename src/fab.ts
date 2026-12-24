import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { UNITS_PER_M } from './balance';
import { TOOL_DEPTH, type ToolKind, type Tools } from './tools';

/** World units per metre: a 300 mm wafer is 1.5 units wide. */
export { UNITS_PER_M };
export const HALF_WIDTH = 10;
export const CEILING = 11;
export const FAB_LENGTH = 90 * UNITS_PER_M;
/** From one tool to the next in a row. */
export const SLOT = 9;
const ZONES: { name: string; color: number; tools: ToolKind[] }[] = [
  // The first ones are seen the most, so they are all different.
  { name: 'EFEM', color: 0xdcefff, tools: ['sorter', 'etcher', 'microscope', 'furnace', 'polisher'] },
  { name: 'LITHO', color: 0xffc247, tools: ['scanner', 'scanner', 'microscope'] },
  { name: 'ETCH', color: 0xc18cff, tools: ['etcher', 'etcher', 'sorter'] },
  { name: 'DEPOSITION', color: 0x54e0c7, tools: ['furnace', 'furnace', 'etcher'] },
  { name: 'IMPLANT', color: 0xff7f8e, tools: ['implanter', 'implanter', 'tester'] },
  { name: 'CMP', color: 0x6fb7ff, tools: ['polisher', 'polisher', 'sorter'] },
  { name: 'METROLOGY', color: 0xa8ec74, tools: ['microscope', 'microscope', 'tester'] },
  { name: 'TEST', color: 0xffa05c, tools: ['tester', 'tester', 'microscope'] },
  { name: 'SHIPPING', color: 0xffffff, tools: ['stocker', 'stocker', 'sorter'] },
];
const zoneAt = (z: number) => ZONES[Math.min(ZONES.length - 1, Math.max(0, Math.floor(-z / UNITS_PER_M / 10)))];
/** What stands at z; n tells the rows apart. */
export const toolAt = (z: number, n: number) => zoneAt(z).tools[n % zoneAt(z).tools.length];

/** Lamps are flat, so that they do not hide the corridor from a camera over the ceiling. */
export const LAMP = new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2);

function floorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#4d5964';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#2f3942';
  for (let x = 24; x < 250; x += 19) for (let y = 24; y < 250; y += 19) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
  g.strokeStyle = '#27313a';
  g.lineWidth = 5;
  g.strokeRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
/** Lines across the floor every 5 m, with the distance and the zone. All in two meshes, since every mesh costs a draw call. */
function floorMarks() {
  const marks = Array.from({ length: 17 }, (_, i) => (i + 1) * 5);
  const lines = new THREE.InstancedMesh(new THREE.PlaneGeometry(HALF_WIDTH * 2, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial(), marks.length);
  // One picture holds all the labels, in two columns.
  const c = document.createElement('canvas');
  const rows = Math.ceil(marks.length / 2);
  c.width = 2048;
  c.height = rows * 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.font = '600 200px Bahnschrift, "DIN Alternate", "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const at = new THREE.Matrix4(), color = new THREE.Color();
  const labels = marks.map((m, i) => {
    const z = -m * UNITS_PER_M, zone = zoneAt(z - 1), col = i % 2, row = Math.floor(i / 2);
    lines.setMatrixAt(i, at.makeScale(1, 1, m % 10 ? 0.1 : 0.28).setPosition(0, 0.012, z));
    lines.setColorAt(i, color.set(zone.color));
    g.fillText(m % 10 ? `${m} m` : `${m} m  ${zone.name}`, col * 1024 + 512, row * 256 + 138, 1000);
    const plane = new THREE.PlaneGeometry(12, 3).rotateX(-Math.PI / 2).translate(0, 0.014, z + 2.1);
    const uv = plane.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (uv.getX(k) + col) / 2, 1 - (row + 1 - uv.getY(k)) / rows);
    return plane;
  });
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return [lines, new THREE.Mesh(mergeGeometries(labels), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }))];
}

/** The corridor that is played in. The floor and the ceiling span the whole width of the fab; `bays.ts` fills the rest. */
export function makeFab(width: number, tools: Tools) {
  const g = new THREE.Group();
  const mid = -FAB_LENGTH / 2 + 20;

  const tex = floorTexture();
  tex.repeat.set(width / 3, (FAB_LENGTH + 40) / 3);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, FAB_LENGTH + 40), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.25 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = mid;
  floor.receiveShadow = true;
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(width, FAB_LENGTH + 40), new THREE.MeshStandardMaterial({ color: 0x35424d, roughness: 1 }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, CEILING, mid);
  g.add(floor, ceil);

  const n = Math.floor((FAB_LENGTH - 15) / SLOT) * 2;
  const lights = new THREE.InstancedMesh(LAMP.clone().scale(0.7, 1, 6.5), new THREE.MeshBasicMaterial(), n);
  const at = new THREE.Matrix4(), color = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const s = i % 2 ? 1 : -1, slot = Math.floor(i / 2);
    const z = -14 - slot * SLOT;
    const zone = zoneAt(z);
    tools.add(toolAt(z, slot + (s > 0 ? 2 : 0)), s * (HALF_WIDTH + 0.1 + TOOL_DEPTH / 2), z, s, 0.8 + ((i * 3) % 4) * 0.05, zone.color);
    lights.setMatrixAt(i, at.makeTranslation(s * 5, CEILING - 0.05, z));
    lights.setColorAt(i, color.set(zone.color));
  }
  g.add(lights, ...floorMarks());
  return g;
}

/** Marker standing at the player's best distance. */
export function makeBestMarker() {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0xffc247 });
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3, 0.12), mat);
    post.position.set(s * 9, 1.5, 0);
    g.add(post);
  }
  const line = new THREE.Mesh(new THREE.BoxGeometry(18, 0.03, 0.2), mat);
  line.position.y = 0.02;
  g.add(line);
  return g;
}
