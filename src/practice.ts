import * as THREE from 'three';
import { AT, award } from './achievements';
import { headingOf, makeAimLine, Rig } from './aim';
import { sfx } from './audio';
import { ASSIST } from './balance';
import { Cell } from './cell';
import { count } from './diagnostics';
import { tell } from './dismiss';
import { type Dialog, Dialogs, MESSAGES } from './dialogs';
import { HALF_WIDTH } from './fab';
import { FLAT, stepFlight } from './flight';
import { practiceLot } from './lots';
import { Carriers } from './oht';
import { progress } from './progress';
import { scores } from './scores';
import { $ } from './dom';
import { aimSun, camera, canvas, isPortrait, type Mode, popUp, powerOf, readSwipe, type Sample, sampleOf, setMood, shared, TAP_PX } from './stage';
import { readNumber, SAVED, saveNumber } from './storage';
import { cancelTweens, updateTweens } from './tween';
import { Debris, type Wafer, WAFER_R } from './wafer';

/* Practice: dummy wafers at drifting error messages, thrown as in Zombie attack. It never ends. */

const ui = { ...shared, closed: $('closed'), accuracy: $('accuracy'), streak: $('streak'), best: $('best-streak'), fixes: $('fixes') };
const root = new THREE.Group();
const dialogs = new Dialogs();
const oht = new Carriers(7.2, -7.2);
const aimLine = makeAimLine();
/** Only dummy wafers, and no weapons. */
const cell = new Cell(root, { supply: practiceLot, onThrown: (wafer, v) => flights.push({ wafer, v }), best: true });
const { robot } = cell;
root.add(dialogs.root, oht.root, aimLine);

/* ---------- State ---------- */
type Flight = { wafer: Wafer; v: THREE.Vector3 };
let flights: Flight[] = [];
/** Thrown wafers. They do not break, so they lie around whole. */
let spent: Debris[] = [];
const MAX_SPENT = 12;
/** Throws that have landed, and how many of them closed a message. */
let thrown = 0, closed = 0, streak = 0;
const BEST_KEY = SAVED.streak.name;
let best = 0;
/** The entry of the current streak in the high scores. */
let kept: ReturnType<typeof scores.keepStreak> = null;
/** For the achievements: misses in a row, and how many messages of each kind have been closed. */
let misses = 0;
let kinds: number[] = [];
/** When this session started, for Definition of Done. */
let sessionAt = 0;
/** The messages speed up with every hit in a row, and calm down after a miss. */
const pace = () => 1 + Math.min(streak, 10) * 0.08;

function refresh() {
  ui.closed.textContent = String(closed);
  ui.accuracy.textContent = `${thrown ? Math.round((closed / thrown) * 100) : 0}%`;
  ui.streak.textContent = String(streak);
  ui.best.textContent = String(best);
}
function hintText() {
  if (cell.hovered) return cell.hovered.label;
  if (cell.busy || closed >= 3) return '';
  if (robot.loaded >= 0) return 'Swipe toward an error: faster flies farther';
  if (cell.has('open')) return 'Tap a wafer';
  if (cell.has('closed')) return 'Tap the FOUP to open it';
  return cell.has('load') ? 'Tap the FOUP to load it' : '';
}

function clear() {
  cancelTweens(); // Abandons every running sequence.
  for (const f of flights) f.wafer.removeFromParent();
  for (const d of spent) d.dispose();
  flights = [];
  spent = [];
  ui.fixes.replaceChildren();
  dialogs.clear();
  cell.clear();
  cancel();
}
function start() {
  clear();
  setMood(false);
  thrown = closed = streak = misses = 0;
  kept = null;
  kinds = MESSAGES.map(() => 0);
  sessionAt = performance.now();
  best = readNumber(BEST_KEY);
  cell.reset();
  resize(isPortrait()); // For the ports bought since.
  refresh();
}

/* ---------- Throwing ---------- */
/** Seconds until a wafer tossed now at this power gets to the message: the arm's swing, then the flight, with some drag. */
const leadTime = (d: Dialog, power: number) => 0.2 / robot.pace - d.mesh.position.z / ((24 + 52 * power) * cell.boost * 0.95);
/** Heading to where the message will be by then. */
function headingTo(d: Dialog, power: number) {
  const at = d.ahead(leadTime(d, power), pace());
  return Math.atan2(at.x, -at.z);
}
/** The same nudge as in Zombie attack, onto a message that is nearly in line. */
function assist(yaw: number, power: number) {
  let off = ASSIST[progress.best('align')];
  let result = yaw;
  for (const d of dialogs.open) {
    const by = headingTo(d, power) - yaw;
    if (Math.abs(by) < Math.abs(off)) { off = by; result = yaw + by; }
  }
  return result;
}
function toss(power: number, loft: number, yaw: number) {
  if (cell.ready) void cell.toss(power, loft, assist(yaw, power), FLAT);
}
/** The wafer bounces off something and stays whole. */
function land({ wafer, v }: Flight, normal: THREE.Vector3, target?: Dialog) {
  // Slowed down, or it would bounce all the way back to the robot.
  const pile = new Debris(wafer, v.multiplyScalar(0.35), normal, 1);
  wafer.removeFromParent();
  root.add(pile.group);
  spent.push(pile);
  if (spent.length > MAX_SPENT) spent.shift()!.dispose();
  sfx.clatter();
  thrown++;
  count('thrown');
  if (target) {
    kinds[target.look]++;
    closed++;
    count('closed');
    streak++;
    kept = scores.keepStreak(streak, kept);
    best = readNumber(BEST_KEY); // Another tab may have set a better one meanwhile.
    if (streak > best && !progress.cheating) saveNumber(BEST_KEY, best = streak);
    if (kinds.every((n) => n)) {
      award('all-errors');
      if (performance.now() - sessionAt <= AT.doneSeconds * 1000) award('dd');
    }
    if (MESSAGES.some(({ text }, i) => text === 'error not exists' && kinds[i] >= AT.unknown)) award('unknown');
    if (closed === thrown && thrown >= AT.flawless) award('flawless');
    if (misses >= AT.retries) award('retry');
    misses = 0;
  } else {
    streak = 0;
    kept = null;
    if (++misses >= AT.misses) award('no-repro');
  }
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
    land(f, new THREE.Vector3(-f.v.x, 0, -f.v.z).normalize(), target);
    sfx.bonk(Math.min(streak, 10) / 10);
    popUp(ui.fixes, target.mesh.position.clone().setY(5), streak > 1 ? `${streak} in a row` : '', 'CLOSED!');
  } else if (p.y <= 0.03) {
    p.y = 0.03;
    land(f, new THREE.Vector3(0, 1, 0));
  } else if (Math.abs(p.x) > HALF_WIDTH - WAFER_R) {
    land(f, new THREE.Vector3(-Math.sign(p.x), 0, 0));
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
  canvas.style.cursor = cell.hover(e) ? 'pointer' : robot.loaded >= 0 ? 'grab' : 'default';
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
    cell.tapAt(e);
  } else if (dy < -TAP_PX) {
    toss(powerOf(speed), THREE.MathUtils.clamp(Math.hypot(dx, dy) / innerHeight / 0.7, 0, 1), headingOf(dx, dy));
  }
}
/** The next sensible step, for scripts: toss at the closest message, or move a FOUP along. */
function autoStep() {
  if (robot.loaded < 0) {
    cell.step();
    return;
  }
  const target = dialogs.open.sort((a, b) => b.mesh.position.z - a.mesh.position.z)[0];
  if (target) toss(0.7, 0.5, headingTo(target, 0.7));
}

/* ---------- Loop ---------- */
const rig = new Rig();
const resize = (portrait: boolean) => rig.place(portrait, cell.stations.length || 1);
function update(dt: number) {
  updateTweens(dt);
  dialogs.update(dt, pace());
  if (dialogs.open.some((d) => d.age >= AT.ignored)) award('wont-fix');
  for (let i = 0; i < 4; i++) flights = flights.filter((f) => fly(f, dt / 4));
  for (const d of spent) d.update(dt);
  cell.update(dt);
  oht.update(dt);
  rig.follow(dt, cell);
  camera.position.copy(rig.eye);
  camera.lookAt(rig.look);
  aimSun(0, -16);
  tell(hintText(), cell.hovered?.label);
  ui.swipe.hidden = !!closed || !cell.ready || !!swipe;
}

export const practice: Mode = {
  root, hud: $('hud-practice'), start, stop: clear, update, resize, down, move, up, cancel,
};
if (import.meta.env.DEV) {
  Object.assign(window, {
    practice: { update, autoStep, camera, dialogs, robot, get stations() { return cell.stations; }, get state() { return { thrown, closed, streak, best, busy: cell.busy, loaded: robot.loaded }; } },
  });
}
