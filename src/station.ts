import * as THREE from 'three';
import { sfx } from './audio';
import { Foup, Hoist, makeLoadPort, PARK_X, RAIL_Y } from './foup';
import { wait } from './tween';
import { type Lot, showLot } from './lots';

/** Where the load ports stand around the robot, as robot theta angles, in the order they are bought. */
const ANGLES = [90, -90, 145, -145].map((d) => (d * Math.PI) / 180);
export const MAX_STATIONS = ANGLES.length;
const railMat = new THREE.MeshStandardMaterial({ color: 0xb8c3cc, metalness: 0.7, roughness: 0.35 });
const cueGeo = new THREE.ConeGeometry(0.32, 0.6, 4).rotateX(Math.PI);
const cueMat = new THREE.MeshBasicMaterial({ color: 0xffc247 });

export type StationSetup = {
  /** What to bring next. While it returns null the port stays empty, and asks again. */
  supply: () => Lot | null;
  /** Speed factor. */
  pace: number;
  /** 1: FOUPs dock by themselves; 2: they also open. */
  auto: number;
};

/** A load port with its own hoist. It keeps itself supplied: an empty FOUP is taken away and the next one ordered. */
export class Station {
  /** Holds the port in the same local frame at every station: the FOUP on the -X side, opening toward the robot. */
  readonly root = new THREE.Group();
  readonly rail: THREE.Mesh;
  readonly theta: number;
  /** Before the first delivery there is none, and while `empty` it is the one that was taken away. */
  foup!: Foup;
  /** empty: waiting for an order; load: hanging and waiting for a tap; closed: docked and waiting for a tap; open: wafers can be picked. */
  state: 'empty' | 'busy' | 'load' | 'closed' | 'open' = 'empty';
  private hoist: Hoist;
  private along: THREE.Vector3;
  private cue = new THREE.Mesh(cueGeo, cueMat);
  private clock = 0;

  constructor(index: number, private setup: StationSetup = { supply: showLot, pace: 1, auto: 0 }) {
    this.hoist = new Hoist(setup.pace);
    this.theta = ANGLES[index];
    const turn = this.theta - Math.PI / 2;
    this.root.rotation.y = turn;
    this.root.add(makeLoadPort(), this.hoist.root, this.cue);
    this.along = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), -turn);
    const park = new THREE.Vector3(PARK_X, RAIL_Y, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
    this.rail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, 420), railMat);
    this.rail.position.set(park.x, park.y, park.z - 209);
    this.refill();
  }

  private refill() {
    this.state = 'empty';
    const lot = this.setup.supply();
    if (lot) void this.deliver(lot);
  }
  private async deliver({ wafers, color }: Lot) {
    this.state = 'busy';
    this.foup = new Foup(wafers, color, this.setup.pace);
    this.root.add(this.foup.root);
    await this.hoist.arrive(this.foup, this.along);
    this.state = 'load';
    if (this.setup.auto >= 1) void this.load();
  }
  async load() {
    this.state = 'busy';
    sfx.servo(0.8);
    await this.hoist.lower(this.foup);
    sfx.clunk();
    await this.foup.dock(true);
    this.state = 'closed';
    if (this.setup.auto >= 2) void this.open();
  }
  async open() {
    this.state = 'busy';
    sfx.clunk();
    await this.foup.open();
    this.state = 'open';
  }
  async swap() {
    this.state = 'busy';
    const old = this.foup;
    await old.close();
    await old.dock(false);
    await this.hoist.raise(old);
    await this.hoist.leave(old, this.along);
    old.dispose();
    await wait(0.1);
    this.refill();
  }
  update(dt: number) {
    if (this.state === 'empty') this.refill();
    this.clock += dt;
    this.cue.visible = this.state === 'load' || this.state === 'closed';
    if (!this.cue.visible) return;
    const { x, y } = this.foup.root.position;
    const bob = Math.abs(Math.sin(this.clock * 4)) * 0.3;
    // Under a hanging FOUP pointing up at it, otherwise on top pointing down.
    const hanging = this.state === 'load';
    this.cue.rotation.x = hanging ? Math.PI : 0;
    this.cue.position.set(x, hanging ? y - 0.5 - bob : y + 2.6 + bob, 0);
  }
  dispose() {
    this.foup?.dispose();
    this.root.removeFromParent();
    this.rail.removeFromParent();
  }
}
