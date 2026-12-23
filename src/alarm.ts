import * as THREE from 'three';
import { damp } from './tween';

/** x, z of each beacon under the ceiling, from near to far. The first ones carry real lights, the rest only a visible beam. */
const PLACES = [[-8.9, -13], [8.9, -32], [-8.9, -54], [8.9, -80]];
const REAL_LIGHTS = 2;
const Y = 9.3, BEAM = 20, SPREAD = 0.17;
const RED = 0xff2414;
/** Someone who asked their system for less motion gets a slow turn. */
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1;

/** Rotating red warning lights. They sweep rather than flash: slow enough to be safe for photosensitive players. */
export class Beacons {
  readonly root = new THREE.Group();
  private heads: THREE.Group[] = [];
  private spots: THREE.SpotLight[] = [];
  private beam = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  private dome = new THREE.MeshBasicMaterial();
  private angle = 0;
  private level = 0;

  constructor() {
    const base = new THREE.MeshStandardMaterial({ color: 0x20272e, roughness: 0.5, metalness: 0.5 });
    const cone = new THREE.ConeGeometry(Math.tan(SPREAD) * BEAM, BEAM, 24, 8, true).translate(0, -BEAM / 2, 0).rotateX(Math.PI / 2);
    const p = cone.attributes.position;
    const colors: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const k = (1 + p.getZ(i) / BEAM) ** 2; // Fades with distance.
      colors.push(k, 0.1 * k, 0.05 * k);
    }
    cone.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    PLACES.forEach(([x, z], i) => {
      const lamp = new THREE.Group();
      lamp.position.set(x, Y, z);
      const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 1.4, 20), base);
      mount.position.y = 0.95;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.48, 20, 14).scale(1, 1.2, 1), this.dome);
      const head = new THREE.Group();
      for (const s of [0, Math.PI]) {
        const b = new THREE.Mesh(cone, this.beam);
        b.rotation.set(-0.16, s, 0, 'YXZ');
        head.add(b);
      }
      if (i < REAL_LIGHTS) {
        const spot = new THREE.SpotLight(RED, 0, 60, 0.5, 0.7, 1);
        spot.target.position.set(0, -4.4, -11);
        head.add(spot, spot.target);
        this.spots.push(spot);
      }
      lamp.add(mount, dome, head);
      this.heads.push(head);
      this.root.add(lamp);
    });
  }
  /** danger: 0 is standby, 1 is a wave, 2 is a boss. */
  update(dt: number, danger: number) {
    this.level = damp(this.level, danger, 2, dt);
    this.angle += dt * (1.1 + this.level * 0.75) * calm;
    this.heads.forEach((h, i) => { h.rotation.y = this.angle * (i % 2 ? -1 : 1) + i * 1.3; });
    const glow = 0.25 + 0.75 * this.level;
    this.beam.opacity = Math.min(0.6, 0.3 * glow);
    this.dome.color.set(RED).multiplyScalar(0.5 + glow);
    for (const s of this.spots) s.intensity = 130 * glow;
  }
}
