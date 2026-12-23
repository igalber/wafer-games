import * as THREE from 'three';
import { clear, D, farInk, FOUP_COLORS, foupDoor, foupFrame, foupWalls, gripper, H, HANG_Y, makeRail, RAIL_Y, vehicle, W } from './foup';
import { camera } from './stage';
import { BLACK, Kit, toon } from './toon';

const PER_LANE = 9;
/** Vehicles farther from the camera than this are drawn coarse; the outline has faded out by then (see `farInk`). */
const DETAIL = 110;
const NEAR = 30, FAR = -430, SPAN = NEAR - FAR;

/** OHT vehicles running along the ceiling rails, one lane in each direction. */
export class Traffic {
  readonly root = new THREE.Group();
  private cars: { x: number; z: number; speed: number; loaded: boolean; color: THREE.Color }[] = [];
  private parts: { mesh: THREE.InstancedMesh; outline?: THREE.InstancedMesh; cargo: boolean; near: boolean }[] = [];
  private m = new THREE.Matrix4();

  /** x positions of the lane running away from the player and of the one coming back. They must keep off the hoist rails. */
  constructor(away: number, back: number) {
    for (const { x, speed } of [{ x: away, speed: -15 }, { x: back, speed: 12 }]) {
      const rail = makeRail(FAR, NEAR);
      rail.position.set(x, RAIL_Y, 0);
      this.root.add(rail);
      const gap = SPAN / PER_LANE;
      for (let i = 0; i < PER_LANE; i++) {
        this.cars.push({ x, z: NEAR - (i + 0.2 + Math.random() * 0.6) * gap, speed, loaded: Math.random() < 0.7, color: new THREE.Color(FOUP_COLORS[this.cars.length % FOUP_COLORS.length]) });
      }
    }
    const top = HANG_Y + H + 0.3;
    const body = gripper(vehicle(), top);
    for (const z of [-0.35, 0.35]) body.box([-0.03, 0.03], [top, RAIL_Y - 0.95], [z - 0.05, z + 0.05], BLACK, { ink: false });
    const model = body.build();
    this.add(model);
    this.batch(model.far, toon, false, false);
    const cargo = foupDoor(foupFrame(), D / 2, H / 2);
    // The wafers inside, seen from the side.
    for (let i = 0; i < 6; i++) cargo.box([-0.72, 0.72], [0.28 + i * 0.22, 0.31 + i * 0.22], [-0.72, 0.72], 0xb9a7e8, { ink: false });
    const lift = (g: THREE.BufferGeometry) => g.translate(0, HANG_Y, 0);
    const { near, ink } = cargo.build();
    this.add({ near: lift(near), ink: lift(ink) }, true);
    this.batch(lift(foupWalls.clone()), clear(0xffffff, 0.35), true);
    this.batch(lift(new Kit(true).box([-D / 2, D / 2], [0, H], [-W / 2, W / 2], 0xd0d0d0, { accent: true, on: 'far' }).build().far), toon, true, false);
    this.update(0);
  }

  /** A detailed model with its outline, which shares the instances. */
  private add({ near, ink }: { near: THREE.BufferGeometry; ink: THREE.BufferGeometry }, cargo = false) {
    const part = this.batch(near, toon, cargo);
    part.mesh.castShadow = true;
    part.outline = new THREE.InstancedMesh(ink, farInk, this.cars.length);
    part.outline.instanceMatrix = part.mesh.instanceMatrix;
    part.outline.frustumCulled = false;
    this.root.add(part.outline);
  }
  private batch(geo: THREE.BufferGeometry, mat: THREE.Material, cargo: boolean, near = true) {
    const mesh = new THREE.InstancedMesh(geo, mat, this.cars.length);
    mesh.frustumCulled = false; // The instances move, so the cached bounds would go stale.
    if (cargo && mat === toon) geo.setAttribute('accent', new THREE.InstancedBufferAttribute(new Float32Array(this.cars.length * 3), 3));
    else if (cargo) mesh.setColorAt(0, this.cars[0].color);
    const part: Traffic['parts'][number] = { mesh, cargo, near };
    this.parts.push(part);
    this.root.add(mesh);
    return part;
  }

  update(dt: number) {
    for (const c of this.cars) {
      c.z += c.speed * dt;
      if (c.z < FAR) c.z += SPAN;
      else if (c.z > NEAR) c.z -= SPAN;
    }
    for (const { mesh, outline, cargo, near } of this.parts) {
      const accent = mesh.geometry.attributes.accent as THREE.InstancedBufferAttribute | undefined;
      let n = 0;
      for (const c of this.cars) {
        if ((cargo && !c.loaded) || Math.abs(c.z - camera.position.z) < DETAIL !== near) continue;
        mesh.setMatrixAt(n, this.m.makeTranslation(c.x, 0, c.z));
        if (accent) c.color.toArray(accent.array, n * 3);
        else if (cargo) mesh.setColorAt(n, c.color);
        n++;
      }
      mesh.count = n;
      if (outline) outline.count = n;
      for (const a of [mesh.instanceMatrix, mesh.instanceColor, accent]) if (a) a.needsUpdate = true;
    }
  }

  /** Whether a wafer at p touches a vehicle or its FOUP. */
  hit(p: THREE.Vector3) {
    return this.cars.some((c) => p.y < RAIL_Y && p.y > (c.loaded ? HANG_Y : RAIL_Y - 0.95)
      && Math.abs(p.x - c.x) < D / 2 + 0.6 && Math.abs(p.z - c.z) < 1.6);
  }
}
