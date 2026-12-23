import * as THREE from 'three';
import { CEILING, FAB_LENGTH, HALF_WIDTH, LAMP } from './fab';
import { D, FOUP_COLORS, H, HANG_Y, RAIL_Y, W } from './foup';

/** Corridors on each side of the one that is played in, as far as the fog lets one see. */
const PER_SIDE = 7;
/** From the middle of one corridor to the middle of the next. */
const PITCH = 32;
export const FAB_WIDTH = (PER_SIDE * 2 + 1) * PITCH;
/** Corridors this near get windows, signal lamps and moving carriers; the others only big plain blocks. */
const DETAILED = 3;
const SLOT = 9;
/** The tool rows start here, as in the main corridor. Up to BACK it is an open aisle across all corridors, with the robot in it. */
const FRONT = -14, BACK = 26;
const FAR = 15 - FAB_LENGTH;
const LANE = 7.2, CARS_PER_LANE = 5;
/** Color of the lamps, from the nearest corridor outwards. */
const LAMPS = { [-1]: [0xffc247, 0xdcefff, 0x54e0c7], 1: [0xdcefff, 0xc18cff, 0xffc247] };
const SIGNALS = [0x5dff9b, 0x5dff9b, 0x5dff9b, 0xffc247, 0x5ad1ff];

type Block = { x: number; y: number; z: number; w: number; h: number; d: number; color: THREE.ColorRepresentation };

/** Neighbouring tool corridors with little detail, all instanced. Nothing in them can be reached or hit. */
export class Bays {
  readonly root = new THREE.Group();
  private box = new THREE.BoxGeometry(1, 1, 1);
  private cars: { x: number; z: number; speed: number; loaded: boolean }[] = [];
  private bodies: THREE.InstancedMesh;
  private cargo: THREE.InstancedMesh;
  private m = new THREE.Matrix4();

  constructor() {
    const solid: Block[] = [], glowing: Block[] = [], lamps: Block[] = [];
    const depth = BACK - FAR, middle = (BACK + FAR) / 2;
    for (const side of [-1, 1] as const) for (let bay = 1; bay <= PER_SIDE; bay++) {
      const centre = side * bay * PITCH;
      const near = bay <= DETAILED;
      const lamp = LAMPS[side][(bay - 1) % 3];
      const slot = near ? SLOT : SLOT * 2;
      for (const s of [-1, 1]) {
        lamps.push(...this.row(FRONT, slot, (z) => ({ x: centre + s * 5, y: CEILING - 0.05, z, w: 0.7, h: 1, d: slot - 2.5, color: lamp })));
        for (const [i, t] of this.row(FRONT, slot, (z, n) => {
          const h = 4 + ((n * 7 + bay * 3 + (s + 1)) % 5) * 0.7;
          const shade = 0.34 + ((n * 3 + bay) % 4) * 0.05; // Darker than the main corridor, which should stand out.
          return { x: centre + s * 12.6, y: h / 2, z, w: 5, h, d: slot - 1, color: new THREE.Color(shade, shade * 1.03, shade * 1.07) };
        }).entries()) {
          solid.push(t);
          const face = centre + s * (HALF_WIDTH + 0.06);
          glowing.push({ x: face, y: t.h * 0.9, z: t.z, w: 0.1, h: 0.13, d: t.d - 0.4, color: lamp });
          if (!near) continue;
          solid.push({ x: face, y: t.h * 0.6, z: t.z + 0.8, w: 0.1, h: t.h * 0.35, d: 4.5, color: 0x0d151c });
          glowing.push({ x: centre + s * 10.8, y: t.h + 0.35, z: t.z + 3, w: 0.22, h: 0.7, d: 0.22, color: SIGNALS[(i * 5 + bay * 2 + s + (i >> 2)) % SIGNALS.length] });
        }
        solid.push({ x: centre + s * LANE, y: RAIL_Y, z: middle, w: 0.5, h: 0.25, d: depth, color: 0x7c8790 });
        if (near) for (let i = 0; i < CARS_PER_LANE; i++) {
          this.cars.push({ x: centre + s * LANE, z: BACK - ((i + Math.random() * 0.8) * depth) / CARS_PER_LANE, speed: s * 13, loaded: Math.random() < 0.7 });
        }
      }
      // Pillars, in the gap between the backs of two rows.
      for (let z = -8; z > FAR; z -= SLOT * 4) {
        solid.push({ x: centre - side * PITCH / 2, y: CEILING / 2, z, w: 1, h: CEILING, d: 1, color: 0x6d7983 });
      }
    }
    // Lambert and unlit: cheap, since they can fill much of a phone's screen.
    this.fill(solid, new THREE.MeshLambertMaterial());
    const glow = new THREE.MeshBasicMaterial();
    this.fill(glowing, glow);
    this.fill(lamps, glow, LAMP);

    this.bodies = this.moving(new THREE.BoxGeometry(1.5, 0.7, 2).translate(0, RAIL_Y - 0.55, 0), 0xdfe5ea);
    this.cargo = this.moving(new THREE.BoxGeometry(D, H, W).translate(0, HANG_Y + H / 2, 0), 0xffffff);
    this.cars.forEach((_, i) => this.cargo.setColorAt(i, new THREE.Color(FOUP_COLORS[i % FOUP_COLORS.length])));
    this.update(0);
  }

  /** One block per slot, from the front to the far end. */
  private row(front: number, slot: number, make: (z: number, n: number) => Block) {
    const out: Block[] = [];
    // Slots of any size start at the same edge.
    for (let n = 0, z = front + (SLOT - slot) / 2; z > FAR; n++, z -= slot) out.push(make(z, n));
    return out;
  }
  private fill(blocks: Block[], mat: THREE.Material, geo: THREE.BufferGeometry = this.box) {
    const mesh = new THREE.InstancedMesh(geo, mat, blocks.length);
    const color = new THREE.Color();
    blocks.forEach((b, i) => {
      mesh.setMatrixAt(i, this.m.makeScale(b.w, b.h, b.d).setPosition(b.x, b.y, b.z));
      mesh.setColorAt(i, color.set(b.color));
    });
    this.root.add(mesh);
  }
  private moving(geo: THREE.BufferGeometry, color: number) {
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color }), this.cars.length);
    mesh.frustumCulled = false; // The instances move, so the cached bounds would go stale.
    this.root.add(mesh);
    return mesh;
  }

  /** Runs the carriers. */
  update(dt: number) {
    this.cars.forEach((c, i) => {
      c.z += c.speed * dt;
      if (c.z < FAR) c.z += BACK - FAR;
      else if (c.z > BACK) c.z -= BACK - FAR;
      this.bodies.setMatrixAt(i, this.m.makeTranslation(c.x, 0, c.z));
      const s = c.loaded ? 1 : 0;
      this.cargo.setMatrixAt(i, this.m.makeScale(s, s, s).setPosition(c.x, 0, c.z));
    });
    this.bodies.instanceMatrix.needsUpdate = this.cargo.instanceMatrix.needsUpdate = true;
  }
}
