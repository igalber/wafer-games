import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DARK, ink, Kit, outlineOf, solid, STEEL, YELLOW } from './toon';
import { damp } from './tween';

/** x, z of each beacon under the ceiling, from near to far. The first ones carry real lights, the rest only a visible beam. */
const PLACES = [[-8.9, -13], [8.9, -32], [-8.9, -54], [8.9, -80]];
const REAL_LIGHTS = 2;
const Y = 9.3, BEAM = 20, SPREAD = 0.17;
const RED = 0xff2414;
/** Someone who asked their system for less motion gets a slow turn. */
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1;

/** Everything but the glass: the mount, a cage, and a gleam. */
function lampModel() {
  const k = new Kit(true)
    .lathe([[0.6, 0.12], [0.6, 0.3], [0.5, 0.36], [0.5, 0.62], [0.36, 0.7], [0.36, 1.6]], DARK, {}, 16)
    .lathe([[0.615, 0.16], [0.615, 0.27]], YELLOW, { ink: false }, 16)
    .add(new THREE.CircleGeometry(0.6, 16).rotateX(Math.PI / 2).translate(0, 0.12, 0), STEEL)
    .add(new THREE.TorusGeometry(0.52, 0.035, 4, 18).rotateX(Math.PI / 2).translate(0, -0.22, 0), STEEL)
    .add(new THREE.SphereGeometry(0.475, 4, 3, 1.8, 0.5, Math.PI / 2 + 0.2, 0.45).scale(1, 1.2, 1).translate(0, 0.12, 0), 0xffc9b8, { glow: 1 });
  for (const a of [0, 1, 2]) k.add(new THREE.TorusGeometry(0.58, 0.035, 4, 14, Math.PI).rotateZ(Math.PI).scale(1, 1.2, 1).rotateY((a * Math.PI) / 3).translate(0, 0.12, 0), STEEL);
  return k.build();
}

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
    const cone = new THREE.ConeGeometry(Math.tan(SPREAD) * BEAM, BEAM, 24, 8, true).translate(0, -BEAM / 2, 0).rotateX(Math.PI / 2);
    const p = cone.attributes.position;
    const colors: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const k = (1 + p.getZ(i) / BEAM) ** 2; // Fades with distance.
      colors.push(k, 0.1 * k, 0.05 * k);
    }
    cone.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const beams = mergeGeometries([0, Math.PI].map((s) => cone.clone().rotateX(-0.16).rotateY(s)));
    PLACES.forEach(([x, z], i) => {
      const lamp = new THREE.Group();
      lamp.position.set(x, Y, z);
      const head = new THREE.Group();
      head.add(new THREE.Mesh(beams, this.beam));
      if (i < REAL_LIGHTS) {
        const spot = new THREE.SpotLight(RED, 0, 60, 0.5, 0.7, 1);
        spot.target.position.set(0, -4.4, -11);
        head.add(spot, spot.target);
        this.spots.push(spot);
      }
      lamp.add(head);
      this.heads.push(head);
      this.root.add(lamp);
    });
    // Only the beams turn, so all the lamps are drawn at once.
    const everywhere = (g: THREE.BufferGeometry) => mergeGeometries(PLACES.map(([x, z]) => g.clone().translate(x, Y, z)));
    const { near, ink: outline } = lampModel(), glass = everywhere(new THREE.SphereGeometry(0.46, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 1.2, 1).translate(0, 0.12, 0));
    this.root.add(solid({ near: everywhere(near), ink: everywhere(outline) }, false), new THREE.Mesh(glass, this.dome), new THREE.Mesh(outlineOf(glass), ink));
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
