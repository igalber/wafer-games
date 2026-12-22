import * as THREE from 'three';

/** World units per metre: a 300 mm wafer is 1.5 units wide. */
export const UNITS_PER_M = 5;
export const HALF_WIDTH = 10;
export const CEILING = 11;
const LENGTH = 90 * UNITS_PER_M;
const ZONES = [
  { name: 'EFEM', color: 0xdcefff }, { name: 'LITHO', color: 0xffc247 }, { name: 'ETCH', color: 0xc18cff },
  { name: 'DEPOSITION', color: 0x54e0c7 }, { name: 'IMPLANT', color: 0xff7f8e }, { name: 'CMP', color: 0x6fb7ff },
  { name: 'METROLOGY', color: 0xa8ec74 }, { name: 'TEST', color: 0xffa05c }, { name: 'SHIPPING', color: 0xffffff },
];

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
function floorText(text: string) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.font = '600 200px Bahnschrift, "DIN Alternate", "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 512, 138, 1000);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(12, 3), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

export function makeFab() {
  const g = new THREE.Group();
  const mid = -LENGTH / 2 + 20;

  const tex = floorTexture();
  tex.repeat.set(12, (LENGTH + 40) / 3);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(36, LENGTH + 40), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.25 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = mid;
  floor.receiveShadow = true;
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(36, LENGTH + 40), new THREE.MeshStandardMaterial({ color: 0x35424d, roughness: 1 }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, CEILING, mid);
  g.add(floor, ceil);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x43525f, roughness: 0.9 });
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(LENGTH + 40, CEILING), wallMat);
    w.rotation.y = (-s * Math.PI) / 2;
    w.position.set(s * 15, CEILING / 2, mid);
    g.add(w);
  }

  const box = new THREE.BoxGeometry(1, 1, 1);
  const o = new THREE.Object3D();
  const col = new THREE.Color();
  const n = Math.floor((LENGTH - 15) / 9) * 2;
  const tools = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.1 }), n);
  const glass = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: 0x0d151c, roughness: 0.1, metalness: 0.6 }), n);
  const strips = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), n);
  const lights = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), n);
  const zoneAt = (z: number) => ZONES[Math.min(ZONES.length - 1, Math.max(0, Math.floor(-z / UNITS_PER_M / 10)))];
  const put = (m: THREE.InstancedMesh, i: number, x: number, y: number, z: number, w: number, h: number, d: number, c?: THREE.ColorRepresentation) => {
    o.position.set(x, y, z);
    o.scale.set(w, h, d);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    if (c !== undefined) m.setColorAt(i, col.set(c));
  };
  for (let i = 0; i < n; i++) {
    const s = i % 2 ? 1 : -1;
    const z = -14 - Math.floor(i / 2) * 9;
    const h = 4 + ((i * 7) % 5) * 0.75;
    const zone = zoneAt(z).color;
    const shade = 0.62 + ((i * 3) % 4) * 0.08;
    put(tools, i, s * 12.6, h / 2, z, 5, h, 8, new THREE.Color(shade, shade * 1.02, shade * 1.05));
    put(glass, i, s * 10.08, h * 0.6, z + 0.8, 0.1, h * 0.35, 4.5);
    put(strips, i, s * 10.06, h * 0.9, z, 0.1, 0.13, 7.6, zone);
    put(lights, i, s * 5, CEILING - 0.05, z, 0.7, 0.08, 6.5, zone);
  }
  g.add(tools, glass, strips, lights);

  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, LENGTH + 40), new THREE.MeshStandardMaterial({ color: 0xb8c3cc, metalness: 0.7, roughness: 0.35 }));
  rail.position.set(-4.35, 8.2, mid);
  g.add(rail);

  for (let m = 5; m <= 85; m += 5) {
    const z = -m * UNITS_PER_M;
    const zone = zoneAt(z - 1);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(HALF_WIDTH * 2, m % 10 ? 0.1 : 0.28), new THREE.MeshBasicMaterial({ color: zone.color }));
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, 0.012, z);
    const label = floorText(m % 10 ? `${m} m` : `${m} m  ${zone.name}`);
    label.position.set(0, 0.014, z + 2.1);
    g.add(line, label);
  }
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
