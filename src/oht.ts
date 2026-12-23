import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { D, FOUP_COLORS, H, HANG_Y, RAIL_Y, W } from './foup';

const PER_LANE = 9;
const NEAR = 30, FAR = -430, SPAN = NEAR - FAR;

function block(w: number, h: number, d: number, color: number, x: number, y: number, z: number) {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const c = new THREE.Color(color);
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3));
  return g;
}

/** OHT vehicles running along the ceiling rails, one lane in each direction. */
export class Traffic {
  readonly root = new THREE.Group();
  private cars: { x: number; z: number; speed: number; loaded: boolean }[] = [];
  private parts: { mesh: THREE.InstancedMesh; cargo: boolean }[] = [];
  private m = new THREE.Matrix4();

  /** x positions of the lane running away from the player and of the one coming back. They must keep off the hoist rails. */
  constructor(away: number, back: number) {
    const railMat = new THREE.MeshStandardMaterial({ color: 0xb8c3cc, metalness: 0.7, roughness: 0.35 });
    for (const { x, speed } of [{ x: away, speed: -15 }, { x: back, speed: 12 }]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, SPAN), railMat);
      rail.position.set(x, RAIL_Y, (NEAR + FAR) / 2);
      this.root.add(rail);
      const gap = SPAN / PER_LANE;
      for (let i = 0; i < PER_LANE; i++) {
        this.cars.push({ x, z: NEAR - (i + 0.2 + Math.random() * 0.6) * gap, speed, loaded: Math.random() < 0.7 });
      }
    }
    const white = 0xdfe5ea, dark = 0x2b333b, top = HANG_Y + H + 0.3;
    const body = mergeGeometries([
      block(1.5, 0.7, 2, white, 0, RAIL_Y - 0.55, 0),
      block(1.3, 0.12, 0.12, dark, 0, RAIL_Y - 0.55, 1.05), block(1.3, 0.12, 0.12, dark, 0, RAIL_Y - 0.55, -1.05),
      block(1, 0.14, 1, dark, 0, top, 0),
      block(0.05, RAIL_Y - 0.9 - top, 0.05, dark, 0, (RAIL_Y - 0.9 + top) / 2, 0.35),
      block(0.05, RAIL_Y - 0.9 - top, 0.05, dark, 0, (RAIL_Y - 0.9 + top) / 2, -0.35),
    ]);
    const strip = new THREE.BoxGeometry(1.52, 0.1, 2.02).translate(0, RAIL_Y - 0.75, 0);
    const y = HANG_Y;
    const trim = mergeGeometries([
      block(D, 0.08, W, 0x555555, 0, y + 0.04, 0),
      block(0.85, 0.06, 0.85, 0xffffff, 0, y + H + 0.18, 0), block(0.5, 0.14, 0.5, 0xffffff, 0, y + H + 0.09, 0),
      block(0.09, H - 0.1, W - 0.1, 0xffffff, D / 2, y + H / 2, 0),
      block(0.9, 0.1, 0.12, 0xffffff, 0, y + H * 0.55, W / 2 + 0.07), block(0.9, 0.1, 0.12, 0xffffff, 0, y + H * 0.55, -W / 2 - 0.07),
    ]);
    const shell = new THREE.BoxGeometry(D, H, W).translate(0, y + H / 2, 0);
    const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
    this.add(body, solid);
    this.add(strip, new THREE.MeshBasicMaterial({ color: 0x5ad1ff }));
    this.add(trim, solid, true);
    this.add(shell, new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5, roughness: 0.15, depthWrite: false }), true);
    this.update(0);
  }

  private add(geo: THREE.BufferGeometry, mat: THREE.Material, cargo = false) {
    const mesh = new THREE.InstancedMesh(geo, mat, this.cars.length);
    mesh.frustumCulled = false; // The instances move, so the cached bounds would go stale.
    mesh.castShadow = !mat.transparent;
    if (cargo) this.cars.forEach((_, i) => mesh.setColorAt(i, new THREE.Color(FOUP_COLORS[i % FOUP_COLORS.length])));
    this.parts.push({ mesh, cargo });
    this.root.add(mesh);
  }

  update(dt: number) {
    this.cars.forEach((c, i) => {
      c.z += c.speed * dt;
      if (c.z < FAR) c.z += SPAN;
      else if (c.z > NEAR) c.z -= SPAN;
      for (const { mesh, cargo } of this.parts) {
        const s = cargo && !c.loaded ? 0 : 1;
        mesh.setMatrixAt(i, this.m.makeScale(s, s, s).setPosition(c.x, 0, c.z));
      }
    });
    for (const { mesh } of this.parts) mesh.instanceMatrix.needsUpdate = true;
  }


  /** Whether a wafer at p touches a vehicle or its FOUP. */
  hit(p: THREE.Vector3) {
    return this.cars.some((c) => p.y < RAIL_Y && p.y > (c.loaded ? HANG_Y : RAIL_Y - 0.95)
      && Math.abs(p.x - c.x) < D / 2 + 0.6 && Math.abs(p.z - c.z) < 1.6);
  }
}
