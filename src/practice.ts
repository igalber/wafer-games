import * as THREE from 'three';
import { frame, headingOf, makeAimLine, slotAt, stationAt } from './aim';
import { sfx } from './audio';
import { Dialogs } from './dialogs';
import { HALF_WIDTH } from './fab';
import { FLAT, launch, stepFlight } from './flight';
import { DOCK_X, PORT_Y } from './foup';
import { practiceLot } from './lots';
import { Traffic } from './oht';
import { HAND, HOME_R, HOME_Z, Robot } from './robot';
import { $, aimSun, camera, canvas, type Mode, popUp, powerOf, readNumber, readSwipe, type Sample, sampleOf, saveNumber, setMood, shared, TAP_PX } from './stage';
import { Station } from './station';
import { cancelTweens, easeIn, updateTweens } from './tween';
import { Debris, type Wafer, WAFER_R } from './wafer';

/* Practice: dummy wafers at drifting error messages, thrown as in Zombie attack. It never ends. */

const ui = { ...shared, closed: $('closed'), accuracy: $('accuracy'), streak: $('streak'), best: $('best-streak'), fixes: $('fixes') };
const root = new THREE.Group();
const robot = new Robot();
const dialogs = new Dialogs();
const traffic = new Traffic(7.2, -7.2);
const aimLine = makeAimLine();
root.add(robot.root, dialogs.root, traffic.root, aimLine);

/* ---------- State ---------- */
let stations: Station[] = [];
let robotBusy = false;
let hovered: Wafer | null = null;
type Flight = { wafer: Wafer; v: THREE.Vector3 };
let flights: Flight[] = [];
/** Thrown wafers. They do not break, so they lie around whole. */
let spent: Debris[] = [];
const MAX_SPENT = 12;
/** Throws that have landed, and how many of them closed a message. */
let thrown = 0, closed = 0, streak = 0;
const BEST_KEY = 'wafer-games.best-streak';
let best = 0;
/** The messages speed up with every hit in a row, and calm down after a miss. */
const pace = () => 1 + Math.min(streak, 10) * 0.08;

function refresh() {
  ui.closed.textContent = String(closed);
  ui.accuracy.textContent = `${thrown ? Math.round((closed / thrown) * 100) : 0}%`;
  ui.streak.textContent = String(streak);
  ui.best.textContent = String(best);
}
function hintText() {
  if (hovered) return hovered.label;
  if (robotBusy || closed >= 3) return '';
  if (robot.loaded >= 0) return 'Swipe toward an error: faster flies farther';
  return stations.some((s) => s.state === 'open') ? 'Tap a wafer' : '';
}

function clear() {
  cancelTweens(); // Abandons every running sequence.
  for (const s of stations) s.dispose();
  for (const f of flights) f.wafer.removeFromParent();
  for (const d of spent) d.dispose();
  stations = [];
  flights = [];
  spent = [];
  ui.fixes.replaceChildren();
  dialogs.clear();
  robot.reset();
  robotBusy = false;
  hovered = null;
  cancel();
}
function start() {
  clear();
  setMood(false);
  robot.pace = 1.4;
  thrown = closed = streak = 0;
  best = readNumber(BEST_KEY);
  // Two ports that load and open by themselves, so that all there is to do is throw.
  for (let i = 0; i < 2; i++) {
    const s = new Station(i, { supply: practiceLot, pace: 1.6, auto: 2 });
    stations.push(s);
    root.add(s.root, s.rail);
  }
  refresh();
}

/* ---------- Robot ---------- */
async function pick(station: Station, slot: number) {
  if (robotBusy || station.state !== 'open' || robot.loaded >= 0) return;
  const { foup } = station;
  const from = foup.slots[slot]?.wafer ? foup.slots[slot] : foup.slots.findLast((s) => s.wafer);
  if (!from) return; // The last one was just taken.
  const wafer = from.wafer!;
  const z = PORT_Y + from.y;
  robotBusy = true;
  hovered = null;
  sfx.servo(0.45);
  await robot.move({ theta: station.theta, z: z - 0.05 }, 0.42);
  await robot.move({ r0: -DOCK_X - HAND }, 0.26);
  await robot.move({ z }, 0.06);
  wafer.position.x = 0;
  robot.arms[0].grip.attach(wafer);
  from.wafer = null;
  robot.arms[0].wafer = wafer;
  await robot.move({ r0: HOME_R }, 0.26);
  if (!foup.remaining) void station.swap();
  await robot.move({ theta: 0, z: HOME_Z }, 0.4);
  robotBusy = false;
}
async function toss(power: number, loft: number, yaw: number) {
  if (robotBusy || robot.loaded < 0) return;
  robotBusy = true;
  await robot.move({ theta: -yaw, r0: 0.05 }, 0.1);
  sfx.whoosh();
  await robot.move({ r0: 2.5 }, 0.1, easeIn);
  const wafer = robot.arms[0].wafer!;
  robot.arms[0].wafer = null;
  root.attach(wafer);
  const v = new THREE.Vector3();
  launch(v, power, loft, yaw, FLAT);
  flights.push({ wafer, v });
  void robot.move({ r0: HOME_R }, 0.3);
  robotBusy = false;
}
/** The wafer bounces off something and stays whole. */
function land({ wafer, v }: Flight, normal: THREE.Vector3, hit: boolean) {
  // Slowed down, or it would bounce all the way back to the robot.
  const pile = new Debris(wafer, v.multiplyScalar(0.35), normal, 1);
  wafer.removeFromParent();
  root.add(pile.group);
  spent.push(pile);
  if (spent.length > MAX_SPENT) spent.shift()!.dispose();
  sfx.clatter();
  thrown++;
  if (hit) {
    closed++;
    streak++;
    if (streak > best) saveNumber(BEST_KEY, best = streak);
  } else streak = 0;
  refresh();
}
const before = new THREE.Vector3();
/** Returns whether the wafer is still in the air. */
function fly(f: Flight, dt: number) {
  const p = f.wafer.position;
  before.copy(p);
  stepFlight(p, f.v, dt);
  f.wafer.rotateY(13 * dt);
  const target = dialogs.open.find((d) => d.struck(before, p));
  if (target) {
    target.close(p, f.v);
    land(f, new THREE.Vector3(-f.v.x, 0, -f.v.z).normalize(), true);
    sfx.bonk(Math.min(streak, 10) / 10);
    popUp(ui.fixes, target.mesh.position.clone().setY(5), streak > 1 ? `${streak} in a row` : '', 'CLOSED!');
  } else if (p.y <= 0.03) {
    p.y = 0.03;
    land(f, new THREE.Vector3(0, 1, 0), false);
  } else if (Math.abs(p.x) > HALF_WIDTH - WAFER_R) {
    land(f, new THREE.Vector3(-Math.sign(p.x), 0, 0), false);
  } else return true;
  return false;
}

/* ---------- Input ---------- */
let swipe: Sample[] | null = null;

function down(e: PointerEvent) { swipe = [sampleOf(e)]; }
function move(e: PointerEvent) {
  if (swipe) {
    swipe.push(sampleOf(e));
    const dx = e.clientX - swipe[0].x, dy = e.clientY - swipe[0].y;
    aimLine.visible = robot.loaded >= 0 && dy < -TAP_PX;
    if (aimLine.visible) aimLine.rotation.y = -headingOf(dx, dy);
    return;
  }
  if (e.pointerType !== 'mouse') return;
  const s = robot.loaded < 0 ? stationAt(e, stations) : undefined;
  hovered = s?.state === 'open' && !robotBusy ? s.foup.slots[slotAt(e, s)]?.wafer ?? null : null;
  canvas.style.cursor = s?.state === 'open' ? 'pointer' : robot.loaded >= 0 ? 'grab' : 'default';
}
function cancel() {
  swipe = null;
  aimLine.visible = false;
}
function up(e: PointerEvent) {
  if (!swipe) return;
  const { dx, dy, speed } = readSwipe(swipe, sampleOf(e));
  cancel();
  if (Math.hypot(dx, dy) < TAP_PX) {
    const s = stationAt(e, stations);
    if (s) void pick(s, slotAt(e, s));
  } else if (dy < -TAP_PX) {
    void toss(powerOf(speed), THREE.MathUtils.clamp(Math.hypot(dx, dy) / innerHeight / 0.7, 0, 1), headingOf(dx, dy));
  }
}
/** Picks a wafer, or tosses at the closest message, leading it. */
function key(k: string) {
  if (k !== ' ' && k !== 'Enter') return;
  if (robot.loaded < 0) {
    const s = stations.find((o) => o.state === 'open');
    if (s) void pick(s, -1);
    return;
  }
  const target = dialogs.open.sort((a, b) => b.mesh.position.z - a.mesh.position.z)[0];
  if (!target) return;
  // The arm takes 0.15 s to let go, and a wafer at this power flies about 58 units per second.
  const at = target.ahead(0.15 - target.mesh.position.z / 58, pace());
  void toss(0.7, 0.5, Math.atan2(at.x, -at.z));
}

/* ---------- Loop ---------- */
const eye = new THREE.Vector3(), look = new THREE.Vector3();
function update(dt: number) {
  updateTweens(dt);
  dialogs.update(dt, pace());
  for (let i = 0; i < 4; i++) flights = flights.filter((f) => fly(f, dt / 4));
  for (const d of spent) d.update(dt);
  for (const s of stations) {
    s.update(dt);
    if (s.state === 'open') for (const { wafer } of s.foup.slots) {
      if (wafer) wafer.position.x = THREE.MathUtils.damp(wafer.position.x, wafer === hovered ? 0.3 : 0, 14, dt);
    }
  }
  traffic.update(dt);
  camera.position.copy(eye);
  camera.lookAt(look);
  aimSun(0, -16);
  const hint = hintText();
  if (ui.hint.textContent !== hint) ui.hint.textContent = hint;
  ui.swipe.hidden = !!closed || robotBusy || robot.loaded < 0 || !!swipe;
}

export const practice: Mode = {
  root, hud: $('hud-practice'), start, stop: clear, update, resize: (portrait) => frame(eye, look, portrait), down, move, up, cancel, key,
};
if (import.meta.env.DEV) {
  Object.assign(window, {
    practice: { update, key, camera, dialogs, robot, get stations() { return stations; }, get state() { return { thrown, closed, streak, best, robotBusy, loaded: robot.loaded }; } },
  });
}
