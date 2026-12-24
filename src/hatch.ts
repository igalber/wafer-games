import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CEILING } from './fab';
import { part } from './suit';
import type { Zombie } from './zombies';

const CAP = 24, SIZE = 2.6;
type Hatch = { z: Zombie; x: number; at: number; open: number };

/** Tiles of the raised floor and the ceiling that flip open for zombies who come in that way, and the mark on the floor where one is about to land. */
export class Hatches {
  readonly root = new THREE.Group();
  private hatches: Hatch[] = [];
  private holes = this.batch(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), 0x07090c);
  private frames = this.batch(new THREE.RingGeometry(SIZE * 0.707, SIZE * 0.8, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2), 0xffc93a);
  /** Hinged at its far edge. */
  private lids = this.batch(mergeGeometries([
    part(new THREE.BoxGeometry(SIZE, 0.1, SIZE), 0x10161c, 0, 0, SIZE / 2),
    part(new THREE.BoxGeometry(SIZE - 0.26, 0.14, SIZE - 0.26), 0x8b98a3, 0, 0, SIZE / 2),
    // The holes of a perforated tile.
    ...Array.from({ length: 16 }, (_, i) => part(new THREE.BoxGeometry(0.22, 0.17, 0.22), 0x2b343d, ((i % 4) - 1.5) * 0.52, 0, SIZE / 2 + (Math.floor(i / 4) - 1.5) * 0.52)),
  ]));
  private marks = this.batch(new THREE.RingGeometry(0.72, 1, 24).rotateX(-Math.PI / 2), 0xff4a4a);

  /** Without a colour the geometry brings its own. */
  private batch(geo: THREE.BufferGeometry, color?: number) {
    const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(color === undefined ? { vertexColors: true } : { color }), CAP);
    m.frustumCulled = false;
    m.count = 0;
    this.root.add(m);
    return m;
  }
  /** Opens one for a zombie that has just been placed. */
  add(z: Zombie) {
    if (this.hatches.length < CAP) this.hatches.push({ z, x: z.position.x, at: z.position.z, open: 0 });
  }
  clear() { this.hatches = []; }

  update(dt: number) {
    this.hatches = this.hatches.filter((h) => {
      h.open = h.z.entering && h.z.hp > 0 ? Math.min(1, h.open + dt * 6) : h.open - dt * 4;
      return h.open > 0;
    });
    const o = new THREE.Object3D();
    let marks = 0;
    const put = (m: THREE.InstancedMesh, i: number) => {
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    };
    this.hatches.forEach(({ z, x, at, open }, i) => {
      const up = z.way === 'ceiling', y = up ? CEILING : 0;
      // Over the ceiling's lower side they are turned to face down.
      o.scale.setScalar(1);
      o.rotation.set(up ? Math.PI : 0, 0, 0);
      o.position.set(x, up ? y - 0.03 : 0.03, at);
      put(this.holes, i);
      o.position.y = up ? y - 0.04 : 0.04;
      put(this.frames, i);
      o.position.set(x, up ? y - 0.1 : 0.1, at - SIZE / 2);
      o.rotation.x = (up ? 1 : -1) * open * 1.9;
      put(this.lids, i);
      if (up && z.entering) {
        o.rotation.x = 0;
        o.position.set(x, 0.05, at);
        o.scale.setScalar(2.6 - 1.2 * z.entered); // Closes in on the spot.
        put(this.marks, marks++);
      }
    });
    this.marks.count = marks;
    this.holes.count = this.frames.count = this.lids.count = this.hatches.length;
    for (const m of [this.holes, this.frames, this.lids, this.marks]) m.instanceMatrix.needsUpdate = true;
  }
}
