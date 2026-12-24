import * as THREE from 'three';
import { CEILING, FAB_LENGTH, HALF_WIDTH, LAMP, SLOT, toolAt } from './fab';
import { D, FOUP_COLORS, H, HANG_Y, RAIL_Y, vehicle, W } from './foup';
import { toon } from './toon';
import { TOOL_DEPTH, type Tools } from './tools';

/** Corridors on each side of the one that is played in, as far as the fog lets one see. */
const PER_SIDE = 7;
/** From the middle of one corridor to the middle of the next. */
const PITCH = 32;
export const FAB_WIDTH = (PER_SIDE * 2 + 1) * PITCH;
/** Corridors this near get real tools, the others only big plain blocks. */
const TOOLED = 2;
/** Corridors this near have moving carriers. */
const BUSY = 3;
/** The tool rows start here, as in the main corridor. Up to BACK it is an open aisle across all corridors, with the robot in it. */
const FRONT = -14, BACK = 26;
const FAR = 15 - FAB_LENGTH;
const LANE = 7.2, CARS_PER_LANE = 5;
/** Color of the lamps, from the nearest corridor outwards. */
const LAMPS = { [-1]: [0xffc247, 0xdcefff, 0x54e0c7], 1: [0xdcefff, 0xc18cff, 0xffc247] };

type Block = { x: number; y: number; z: number; w: number; h: number; d: number; color: THREE.ColorRepresentation };

/** Neighbouring tool corridors with little detail, all instanced. Nothing in them can be reached or hit. */
export class Bays {
  readonly root = new THREE.Group();
  private box = new THREE.BoxGeometry(1, 1, 1);
  private cars: { x: number; z: number; speed: number; loaded: boolean }[] = [];
  private bodies: THREE.InstancedMesh;
  private cargo: THREE.InstancedMesh;
  private m = new THREE.Matrix4();

  constructor(tools: Tools) {
    const solid: Block[] = [], glowing: Block[] = [], lamps: Block[] = [];
    const depth = BACK - FAR, middle = (BACK + FAR) / 2;
    for (const side of [-1, 1] as const) for (let bay = 1; bay <= PER_SIDE; bay++) {
      const centre = side * bay * PITCH;
      const near = bay <= TOOLED;
      const lamp = LAMPS[side][(bay - 1) % 3];
      const slot = near ? SLOT : SLOT * 2;
      for (const s of [-1, 1]) {
        lamps.push(...this.row(FRONT, slot, (z) => ({ x: centre + s * 5, y: CEILING - 0.05, z, w: 0.7, h: 1, d: slot - 2.5, color: lamp })));
        // Darker than the main corridor, which should stand out.
        const shade = (n: number) => 0.34 + ((n * 3 + bay) % 4) * 0.05;
        const x = centre + s * (HALF_WIDTH + 0.1 + TOOL_DEPTH / 2);
        if (near) this.row(FRONT, slot, (z, n) => ({ z, n })).forEach(({ z, n }) => tools.add(toolAt(z, n + bay * 2 + (s > 0 ? 1 : 0)), x, z, s, shade(n) * 1.3, lamp, true));
        else for (const t of this.row(FRONT, slot, (z, n) => {
          const h = 4 + ((n * 7 + bay * 3 + (s + 1)) % 5) * 0.7;
          return { x, y: h / 2, z, w: TOOL_DEPTH, h, d: slot - 1, color: new THREE.Color(shade(n), shade(n) * 1.03, shade(n) * 1.07) };
        })) {
          solid.push(t);
          glowing.push({ x: centre + s * (HALF_WIDTH + 0.06), y: t.h * 0.9, z: t.z, w: 0.1, h: 0.13, d: t.d - 0.4, color: lamp });
        }
        solid.push({ x: centre + s * LANE, y: RAIL_Y, z: middle, w: 0.5, h: 0.25, d: depth, color: 0x7c8790 });
        if (bay <= BUSY) for (let i = 0; i < CARS_PER_LANE; i++) {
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

    this.bodies = this.moving(vehicle().build().far, toon);
    this.cargo = this.moving(new THREE.BoxGeometry(D, H, W).translate(0, HANG_Y + H / 2, 0), new THREE.MeshLambertMaterial());
    this.cars.forEach((_, i) => this.cargo.setColorAt(i, new THREE.Color(FOUP_COLORS[i % FOUP_COLORS.length])));
    this.update(0);
  }

  /** One thing per slot, from the front to the far end. */
  private row<T>(front: number, slot: number, make: (z: number, n: number) => T) {
    const out: T[] = [];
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
  private moving(geo: THREE.BufferGeometry, mat: THREE.Material) {
    const mesh = new THREE.InstancedMesh(geo, mat, this.cars.length);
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
