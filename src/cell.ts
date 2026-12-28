import * as THREE from 'three';
import { slotAt, stationAt } from './aim';
import { sfx } from './audio';
import { HOIST_PACE, SERVO_PACE, TOSS_BOOST, type TrackId } from './balance';
import { launch, type Pitch } from './flight';
import { DOCK_X, PORT_Y } from './foup';
import type { Lot } from './lots';
import { progress } from './progress';
import { ARM_GAP, HAND, HOME_R, HOME_Z, Robot } from './robot';
import { Station } from './station';
import { easeIn } from './tween';
import type { Wafer } from './wafer';

type Setup = {
  /** What the ports bring. */
  supply: () => Lot | null;
  /** The robot is back, facing the corridor, with at least one wafer. */
  onHeld?: () => void;
  /** A wafer has just left the gripper. It is a child of the mode's root. */
  onThrown: (wafer: Wafer, v: THREE.Vector3) => void;
  /** Speed of the robot before upgrades. */
  tempo?: number;
  /** Height at which wafers are carried and thrown. */
  height?: number;
  /** Has every upgrade at the best level that the player has ever had, on whatever node: for the modes that are the same on all of them. */
  best?: boolean;
};

/** The robot with its load ports, the same in every mode: `reset` gives them the upgrades bought so far. */
export class Cell {
  readonly robot = new Robot();
  stations: Station[] = [];
  busy = false;
  /** The wafer under the mouse. */
  hovered: Wafer | null = null;
  private queued: { station: Station; slot: number } | null = null;

  constructor(private root: THREE.Group, private setup: Setup) { root.add(this.robot.root); }

  /** Running sequences must be cancelled first. */
  clear() {
    for (const s of this.stations) s.dispose();
    this.stations = [];
    this.robot.reset();
    this.busy = false;
    this.queued = this.hovered = null;
  }
  private level(track: TrackId) { return this.setup.best ? progress.best(track) : progress.level(track); }
  reset() {
    this.clear();
    progress.renew();
    this.robot.dual = this.level('arm') > 0;
    this.robot.pace = SERVO_PACE[this.level('servo')] * (this.setup.tempo ?? 1);
    for (let i = 0; i <= this.level('port'); i++) {
      const s = new Station(i, { supply: this.setup.supply, pace: HOIST_PACE[this.level('hoist')], auto: this.level('auto') });
      this.stations.push(s);
      this.root.add(s.root, s.rail);
    }
  }
  /** Whether a wafer can be tossed now. */
  get ready() { return !this.busy && this.robot.loaded >= 0; }
  has(state: Station['state']) { return this.stations.some((s) => s.state === state); }
  get boost() { return TOSS_BOOST[this.level('toss')]; }

  /** Moves a FOUP along, or picks the wafer in the slot (-1: the top one). */
  tap(station: Station, slot: number) {
    if (station.state === 'load') void station.load();
    else if (station.state === 'closed') void station.open();
    else if (station.state === 'open') void this.pick(station, slot);
  }
  tapAt(e: PointerEvent) {
    const s = stationAt(e, this.stations);
    if (s) this.tap(s, slotAt(e, s));
  }
  /** Returns whether there is something to tap under the mouse. */
  hover(e: PointerEvent) {
    const s = stationAt(e, this.stations);
    this.hovered = s?.state === 'open' ? s.foup.slots[slotAt(e, s)]?.wafer ?? null : null;
    return !!s && s.state !== 'busy';
  }
  /** Taps the port that is furthest along, and fills both arms on one trip. Returns false when there is none to tap. */
  step() {
    for (const state of ['open', 'closed', 'load'] as const) {
      const s = this.stations.find((o) => o.state === state);
      if (!s) continue;
      this.tap(s, -1);
      if (state === 'open' && this.robot.dual) this.queued = { station: s, slot: -1 }; // One for the reserve.
      return true;
    }
    return false;
  }

  /** Loads one wafer, the tapped one or the top one. A tap on another FOUP meanwhile is served on the same trip while an arm is free. */
  private async pick(station: Station, slot: number) {
    const { robot } = this;
    if (this.busy) {
      this.queued = { station, slot };
      return;
    }
    if (station.state !== 'open' || robot.free < 0) return;
    this.busy = true;
    sfx.servo(0.45);
    let next: typeof this.queued = { station, slot };
    for (let first = true; next; first = false) {
      this.hovered = null;
      await this.take(next.station, next.slot, first || next.station !== station ? 0.42 : 0.15);
      station = next.station;
      next = this.queued?.station.state === 'open' && robot.free >= 0 ? this.queued : null;
      if (next) this.queued = null;
    }
    await robot.move({ theta: 0, z: this.setup.height ?? HOME_Z }, 0.4);
    this.busy = false;
    this.setup.onHeld?.();
    this.runQueue();
  }
  /** Takes a wafer out of an open FOUP with a free arm, turning there in the given time. */
  private async take(station: Station, slot: number, time: number) {
    const { robot } = this, { foup } = station;
    const from = foup.slots[slot]?.wafer ? foup.slots[slot] : foup.slots.findLast((s) => s.wafer)!;
    const arm = robot.free;
    const wafer = from.wafer!;
    const z = PORT_Y + from.y - arm * ARM_GAP;
    const reach = arm ? 'r1' : 'r0';
    await robot.move({ theta: station.theta, z: z - 0.05 }, time);
    await robot.move({ [reach]: -DOCK_X - HAND }, 0.26);
    await robot.move({ z }, 0.06);
    wafer.position.x = 0;
    robot.arms[arm].grip.attach(wafer);
    from.wafer = null;
    robot.arms[arm].wafer = wafer;
    await robot.move({ [reach]: HOME_R }, 0.26);
    if (!foup.remaining) void station.swap();
  }
  private runQueue() {
    const q = this.queued;
    this.queued = null;
    if (q) void this.pick(q.station, q.slot);
  }
  async toss(power: number, loft: number, yaw: number, pitch: Pitch) {
    const { robot } = this;
    if (!this.ready) return;
    this.busy = true;
    const i = robot.loaded, arm = robot.arms[i];
    const reach = i ? 'r1' : 'r0';
    await robot.move({ theta: -yaw, [reach]: 0.05 }, 0.1);
    sfx.whoosh();
    await robot.move({ [reach]: 2.5 }, 0.1, easeIn);
    const wafer = arm.wafer!;
    arm.wafer = null;
    this.root.attach(wafer);
    const v = new THREE.Vector3();
    launch(v, power, loft, yaw, pitch, this.boost);
    this.setup.onThrown(wafer, v);
    void robot.move({ [reach]: HOME_R }, 0.3);
    this.busy = false;
    this.runQueue();
  }

  update(dt: number) {
    for (const s of this.stations) {
      s.update(dt);
      if (s.state === 'open') for (const { wafer } of s.foup.slots) {
        if (wafer) wafer.position.x = THREE.MathUtils.damp(wafer.position.x, wafer === this.hovered ? 0.3 : 0, 14, dt);
      }
    }
  }
}
