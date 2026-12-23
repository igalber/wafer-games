import * as THREE from 'three';

const CAP = 220;
type Drop = { p: THREE.Vector3; v: THREE.Vector3; size: number; life: number; color: THREE.Color };

/** Blobs of goo that fly off a zombie, land and dry up. */
export class Splats {
  readonly mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial(), CAP);
  private drops: Drop[] = [];
  private m = new THREE.Matrix4();

  constructor() {
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color());
  }
  burst(at: THREE.Vector3, color: THREE.ColorRepresentation, count: number, force = 1) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, s = (2 + Math.random() * 6) * force;
      this.drops.push({
        p: new THREE.Vector3(at.x, 2 + Math.random() * 2.5 * force, at.z),
        v: new THREE.Vector3(Math.cos(a) * s, 3 + Math.random() * 7 * force, Math.sin(a) * s),
        size: (0.08 + Math.random() * 0.2) * Math.sqrt(force),
        life: 1.6 + Math.random() * 1.4,
        color: new THREE.Color(color).multiplyScalar(0.7 + Math.random() * 0.5),
      });
    }
    this.drops.splice(0, Math.max(0, this.drops.length - CAP));
  }
  clear() { this.drops = []; }
  update(dt: number) {
    this.drops = this.drops.filter((d) => (d.life -= dt) > 0);
    this.drops.forEach((d, i) => {
      let flat = 1;
      if (d.p.y > 0.05) {
        d.v.y -= 20 * dt;
        d.p.addScaledVector(d.v, dt);
      } else {
        d.p.y = 0.04;
        flat = 2;
      }
      const s = d.size * Math.min(1, d.life * 2);
      this.mesh.setMatrixAt(i, this.m.makeScale(s * flat, flat > 1 ? s * 0.25 : s, s * flat).setPosition(d.p));
      this.mesh.setColorAt(i, d.color);
    });
    this.mesh.count = this.drops.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
