import * as THREE from 'three';
import { AT, award } from './achievements';
import { frame, frameHeld } from './aim';
import { sfx } from './audio';
import { SWERVE } from './balance';
import { begin, record as recordForBoard, reportResult } from './board';
import { Cell } from './cell';
import { Crew } from './crew';
import { tell } from './dismiss';
import { count, track } from './diagnostics';
import { CEILING, HALF_WIDTH, makeBestMarker, UNITS_PER_M } from './fab';
import { launch, LOFTED, stepFlight } from './flight';
import { showLot } from './lots';
import { Carriers, CRUSH_R } from './oht';
import { progress } from './progress';
import { scores } from './scores';
import { $ } from './dom';
import { aimSun, camera, canvas, isPortrait, type Mode, powerOf, readSwipe, type Sample, sampleOf, setMood, shared, TAP_PX } from './stage';
import { readNumber, SAVED, saveNumber } from './storage';
import { shareResult } from './share';
import { cancelTweens, updateTweens, wait } from './tween';
import { Debris, Wafer, WAFER_R } from './wafer';

/* Olympics: one wafer at a time, thrown for distance. */

const ui = {
  ...shared, best: $('far-best'), left: $('left'), total: $('total'),
  distance: $('distance'), result: $('result'), injured: $('injured'), injuredStat: $('injured-stat'),
  lot: $('lot'), lotText: $('lot-text'), lotBoard: $('lot-board'), lotInvite: $('lot-invite'),
};
const root = new THREE.Group();
const marker = makeBestMarker();
/** Over the second pair of people, where a strong throw is high enough to reach a carrier. */
const oht = new Carriers(4.35, -7.2, [-72.5, -153.5, -234.5], 4.5, [3, 6], landed);
root.add(marker, oht.root);
let crew: Crew | null = null;
/** Height of a throw. */
const THROW_Z = 2.6;
/** Patterned wafers only, and no weapons. */
const cell = new Cell(root, { supply: showLot, onHeld: held, onThrown: thrown, tempo: 0.6, height: THROW_Z, best: true });
const { robot } = cell;

/* ---------- State ---------- */
/** port: the next step is a tap on a FOUP or a wafer; held: facing the corridor, ready to toss; done: the result of the lot is on screen. */
type State = 'busy' | 'port' | 'held' | 'flying' | 'landed' | 'done';
let state: State = 'busy';
/** Shown while busy; the other states have hints of their own. */
let note = '';
let flying: Wafer | null = null;
/** Throws in a lot, whichever FOUPs the wafers come from, and how many are left. */
const LOT = 8;
let left = LOT;
let slowmo = 0;
/** What the wafer did to a carrier that is still falling; the throw counts once it has landed. */
let pending: { wafer: Wafer; what: string } | null = null;
let total = 0;
let lotBest = 0;
let lotInjured = 0;
/** Whether the lot has set the best distance. */
let lotRecord = false;
/** Metres taken off the lot total for hitting someone; the throw itself scores nothing. */
const INJURY_PENALTY = 20;
let shake = 0;
const velocity = new THREE.Vector3(), jolt = new THREE.Vector3();
let debris: Debris[] = [];
const BEST_KEY = SAVED.metres.name;
let best = readNumber(BEST_KEY);
const metres = (m: number) => `${m.toFixed(1).replace('-', '\u2212')} m`;

const views: Record<'all' | 'load' | 'port' | 'aim', [THREE.Vector3, THREE.Vector3]> = {
  // Both set in `resize`: `all` and `aim`.
  all: [new THREE.Vector3(), new THREE.Vector3()],
  load: [new THREE.Vector3(2.2, 4.4, 9.5), new THREE.Vector3(-2.7, 3.7, 0)],
  port: [new THREE.Vector3(0.5, 4.1, 4), new THREE.Vector3(-3.6, 2.3, 0)],
  // High enough to see who is in the corridor before throwing.
  aim: [new THREE.Vector3(), new THREE.Vector3()],
};
function resize(portrait: boolean) {
  frame(...views.all, portrait, cell.stations.length || 1);
  if (portrait) frameHeld(...views.aim, THROW_Z);
  else {
    views.aim[0].set(0, 5.2, 2.6);
    views.aim[1].set(0, 2.14, -7.4);
  }
  if (state === 'held') view('aim');
  else if (state === 'port' || state === 'done') view('load');
}
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
const wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3();
function view(name: keyof typeof views) {
  if (isPortrait() && name !== 'aim') name = 'all';
  wantPos.copy(views[name][0]);
  wantLook.copy(views[name][1]);
}
/** One port is seen from close by; more of them only fit into the view from behind. An upright screen always has that view. */
function viewPorts() {
  if (cell.stations.length > 1) view('all');
  else if (cell.has('closed') || cell.has('open')) view('port');
  else if (!cell.has('busy')) view('load');
}

function refresh() {
  ui.best.textContent = metres(best);
  ui.total.textContent = metres(total);
  ui.left.textContent = String(left);
  ui.injured.textContent = String(crew!.injured);
  ui.injuredStat.hidden = !crew!.injured;
  marker.visible = best > 0;
  marker.position.z = -best * UNITS_PER_M;
}
function hintText() {
  if (state === 'busy') return note;
  if (state === 'held') return 'Swipe up to toss: faster for distance, longer for height. Mind the people';
  if (state !== 'port') return '';
  if (cell.hovered) return cell.hovered.label;
  if (cell.busy) return '';
  if (cell.ready) return 'Tap one more for the second arm, or swipe up to toss';
  if (cell.has('open')) return 'Tap a wafer';
  if (cell.has('closed')) return 'Tap the FOUP to open it';
  return cell.has('load') ? 'Tap the FOUP to load it' : '';
}
function clear() {
  cancelTweens(); // Abandons every running sequence.
  crew?.root.removeFromParent();
  flying?.removeFromParent();
  for (const d of debris) d.dispose();
  debris = [];
  crew = flying = swipe = pending = null;
  oht.reset(false);
  cell.clear();
  state = 'busy';
  note = '';
  slowmo = 0;
  ui.distance.hidden = ui.result.hidden = ui.lot.hidden = true;
  document.body.classList.remove('grief');
}

/* ---------- Sequence ---------- */
function start() {
  clear();
  setMood(false);
  cell.reset();
  resize(isPortrait()); // For the ports bought since.
  crew = new Crew();
  oht.reset(true);
  root.add(crew.root);
  best = readNumber(BEST_KEY);
  view('load');
  viewPorts();
  camPos.copy(wantPos);
  camLook.copy(wantLook);
  newLot();
}
function newLot() {
  total = lotBest = lotInjured = 0;
  left = LOT;
  lotRecord = false;
  begin('olympics', true);
  refresh();
  next();
}
/** The robot is back with a wafer. With an arm to spare, it waits for one more. */
function held() {
  sfx.chime();
  if (robot.free >= 0 && left > 1 && cell.has('open')) return;
  state = 'held';
  view('aim');
}
/** Back to the ports, or straight to the next throw if there is a wafer in reserve. */
function next() {
  if (robot.loaded >= 0) {
    state = 'held';
    view('aim');
    return;
  }
  state = 'port';
  view('load'); // While the FOUP is still on its way.
}
const probe = new THREE.Vector3(), probeV = new THREE.Vector3();
/** Whether a throw would come down without touching anyone or the tools. */
function clean(power: number, loft: number, yaw: number) {
  probe.set(Math.sin(yaw) * 4, THROW_Z, -Math.cos(yaw) * 4);
  launch(probeV, power, loft, yaw, LOFTED, cell.boost);
  while (probe.y > 0.03 && probe.y < CEILING) {
    stepFlight(probe, probeV, 1 / 60);
    if (crew!.near(probe, 0.6) || Math.abs(probe.x) > HALF_WIDTH - WAFER_R) return false;
  }
  return true;
}
/** Whether a throw like this would about hit a carrier. */
function atCarrier(power: number, loft: number, yaw: number) {
  const p = new THREE.Vector3(Math.sin(yaw) * 4, THROW_Z, -Math.cos(yaw) * 4), v = new THREE.Vector3();
  launch(v, power, loft, yaw, LOFTED, cell.boost);
  for (let t = 0; t < 5 && p.y > 0.03; t += 1 / 60) {
    stepFlight(p, v, 1 / 60);
    if (oht.touching(p, t, 1)) return true;
  }
  return false;
}
/** The aligner: the smallest change of heading, within its reach, that hurts nobody. It leaves a throw at a carrier alone. */
function assist(power: number, loft: number, yaw: number) {
  if (atCarrier(power, loft, yaw)) return yaw;
  for (let by = 0; by <= SWERVE[progress.best('align')]; by += 0.01) {
    for (const to of [yaw - by, yaw + by]) if (clean(power, loft, to)) return to;
  }
  return yaw;
}
function toss(power: number, loft: number, aim: number) {
  if (!cell.ready) return;
  state = 'busy';
  note = '';
  // The corridor is long and narrow, so the swipe angle counts for little.
  void cell.toss(power, loft, assist(power, loft, aim * 0.12), LOFTED);
}
function thrown(wafer: Wafer, v: THREE.Vector3) {
  count('silicon');
  flying = wafer;
  velocity.copy(v);
  left--;
  ui.distance.hidden = false;
  state = 'flying';
}
/** The wafer breaks where it is. */
function shatter(normal: THREE.Vector3) {
  const wafer = flying!;
  flying = null;
  state = 'landed';
  const pile = new Debris(wafer, velocity, normal, 60);
  wafer.removeFromParent();
  root.add(pile.group);
  debris.push(pile);
  if (debris.length > 3) debris.shift()!.dispose();
  sfx.shatter();
  slowmo = 0.7;
  return wafer;
}
/** The wafer has hit a carrier, which falls. */
function unhook() {
  sfx.unhook();
  pending = { wafer: shatter(new THREE.Vector3(0, -1, 0)), what: 'Knocked down a carrier' };
  slowmo = 0; // Or the people below would have more time than the carrier takes.
  wantPos.set(pending.wafer.position.x * 0.6, 4.6, pending.wafer.position.z + 13);
  wantLook.set(pending.wafer.position.x, 2.8, pending.wafer.position.z);
}
/** A carrier has come down, on anyone who was there. */
function landed(at: THREE.Vector3) {
  sfx.crash();
  shake = 0.9;
  if (!pending) return;
  const { wafer, what } = pending, victims = crew!.crush(at, CRUSH_R);
  pending = null;
  if (victims.length) award('oht');
  slowmo = 0.7;
  void settle(wafer, victims.length ? `Your carrier hurt ${victims.length > 1 ? `${victims.length} people` : 'someone'}. This throw does not count` : what, victims, at);
}
const smash = (normal: THREE.Vector3, what: string, victim?: THREE.Vector3) => settle(shatter(normal), what, victim ? [victim] : []);
/** Counts the throw. victims is where the people hurt by it stood, wreck where a carrier lies. */
async function settle(wafer: Wafer, what: string, victims: THREE.Vector3[], wreck?: THREE.Vector3) {
  const [victim] = victims;
  const d = Math.max(0, -wafer.position.z / UNITS_PER_M), penalty = -INJURY_PENALTY * victims.length;
  total += victim ? penalty : d;
  if (victim) {
    lotInjured += victims.length;
    for (const _ of victims) count('injured');
    sfx.injury();
    document.body.classList.add('grief');
    if (lotInjured >= AT.injured) award('ehs');
  } else {
    lotBest = Math.max(lotBest, d);
    scores.addThrow(d);
    recordForBoard('olympics', [d]); // Not rounded, or the board, which rounds it again, could show another distance than the game.
    if (d > AT.metres) award('die-shot');
  }
  best = readNumber(BEST_KEY); // Another tab may have set a better one meanwhile.
  const record = !victim && d > best && !progress.cheating;
  if (record) {
    best = d;
    lotRecord = true;
    saveNumber(BEST_KEY, d);
  }
  ui.distance.textContent = metres(victim ? penalty : d);
  ui.result.hidden = false;
  ui.result.textContent = record ? `New best. ${what}` : what;
  refresh();
  if (victim && wreck) {
    // Bodies fall away from the wreck, to any side: from far enough to see both.
    const x = victim.x + Math.sign(victim.x - wreck.x) * 1.5;
    wantPos.set(x * 0.7, 6, Math.max(victim.z, wreck.z) + 12);
    wantLook.set(x, 1.2, victim.z);
  } else if (victim) {
    // From the middle of the corridor, so that the whole body is in view.
    wantPos.set(victim.x + (victim.x > 0 ? -4.8 : 4.8), 4.2, victim.z + 2.2);
    wantLook.set(victim.x, 1.5, victim.z - 3);
  } else {
    wantPos.set(wafer.position.x * 0.6, 3.4, wafer.position.z + 7);
    wantLook.set(wafer.position.x, 0.6, wafer.position.z - 3);
  }
  await wait(victim ? 5.5 : 3);
  document.body.classList.remove('grief');
  ui.distance.hidden = ui.result.hidden = true;
  if (left) {
    next();
    return;
  }
  view('load');
  state = 'done';
  void reportResult('olympics', ui.lotBoard, ui.lotInvite, lotRecord);
  if (!lotInjured) award('zero-defects');
  if (total < 0) award('negative-yield');
  if (!progress.cheating) track('lot', { best: lotBest, total, injured: lotInjured }, 'olympics');
  ui.lotText.textContent = `${lotRecord ? 'New best throw' : 'Longest throw'}: ${metres(lotBest)}. Lot total: ${metres(total)}${lotInjured ? `, with ${lotInjured} injured` : ''}.`;
  ui.lot.hidden = false;
}
function nextLot() {
  if (state !== 'done') return;
  ui.lot.hidden = true;
  crew!.staff();
  newLot();
}

$('next-lot').addEventListener('click', nextLot);
$('lot-share').addEventListener('click', () => void shareResult({
  mode: 'Wafer toss Olympics', label: 'Longest throw', value: metres(lotBest), record: lotRecord, color: '#7cc8fa',
  stats: [['High score', metres(best)], ['Lot total', metres(total)], ['People injured', String(lotInjured)]],
  eye: new THREE.Vector3(0, 4.4, -3), look: new THREE.Vector3(0, 1.8, -16),
}, `I tossed a wafer ${metres(lotBest)} down the fab in Wafer Games. Can you beat that?`));

/* ---------- Input ---------- */
let swipe: Sample[] | null = null;

function down(e: PointerEvent) { swipe = [sampleOf(e)]; }
function move(e: PointerEvent) {
  swipe?.push(sampleOf(e));
  if (e.pointerType !== 'mouse') return;
  const over = state === 'port' && cell.hover(e);
  if (state !== 'port') cell.hovered = null;
  canvas.style.cursor = over ? 'pointer' : cell.ready ? 'grab' : 'default';
}
function up(e: PointerEvent) {
  if (!swipe) return;
  const { dx, dy, speed } = readSwipe(swipe, sampleOf(e));
  swipe = null;
  if (state !== 'held' && state !== 'port') return;
  if (dy < -Math.max(TAP_PX, innerHeight * 0.07)) toss(powerOf(speed), THREE.MathUtils.clamp(-dy / innerHeight / 0.7, 0, 1), Math.atan2(dx, -dy));
  else if (state === 'port') cell.tapAt(e);
}
function cancel() { swipe = null; }
/** The next sensible step, for scripts: move a FOUP along, toss straight ahead, or start the next lot. */
function autoStep() {
  if (state === 'port' && robot.loaded < 0) cell.step();
  else if (state === 'done') nextLot();
  else if (state === 'held' || state === 'port') toss(0.6 + Math.random() * 0.3, 0.3 + Math.random() * 0.4, 0);
}

/* ---------- Loop ---------- */
function fly(dt: number) {
  const w = flying!;
  const p = w.position;
  stepFlight(p, velocity, dt);
  w.rotateY(13 * dt);
  ui.distance.textContent = metres(Math.max(0, -p.z / UNITS_PER_M));
  wantPos.set(p.x * 0.7, Math.min(p.y + 2.5, CEILING - 0.6), p.z + 5.2);
  wantLook.set(p.x, p.y - 0.4, p.z - 5);
  const victim = crew!.hit(p, velocity);
  if (victim) {
    void smash(new THREE.Vector3(-velocity.x, 0, -velocity.z).normalize(), 'You hurt someone. This throw does not count', victim);
  } else if (oht.hit(p)) {
    unhook();
  } else if (p.y <= 0.03) {
    p.y = 0.03;
    void smash(new THREE.Vector3(0, 1, 0), 'Shattered on the floor');
  } else if (p.y >= CEILING - 0.1) {
    award('z-max');
    void smash(new THREE.Vector3(0, -1, 0), 'Hit the ceiling. Try a shorter swipe');
  } else if (Math.abs(p.x) > HALF_WIDTH - WAFER_R && p.z < -9) {
    void smash(new THREE.Vector3(-Math.sign(p.x), 0, 0), 'Hit a tool. Swipe straighter');
  }
}
function update(dt: number) {
  updateTweens(dt);
  slowmo = Math.max(0, slowmo - dt);
  for (let i = 0; i < 4 && state === 'flying'; i++) fly(dt / 4);
  const slow = slowmo > 0 ? dt * 0.3 : dt;
  for (const d of debris) d.update(slow);
  crew?.update(slow, camera.position);
  oht.update(dt);
  cell.update(dt);
  if (state === 'port') viewPorts();
  const follow = 1 - Math.exp(-(state === 'flying' ? 14 : 4) * dt);
  camPos.lerp(wantPos, follow);
  camLook.lerp(wantLook, follow);
  camera.position.copy(camPos);
  shake = Math.max(0, shake - dt);
  if (shake) camera.position.add(jolt.randomDirection().multiplyScalar(shake * 0.5));
  camera.lookAt(camLook);
  aimSun(camLook.x, camLook.z);
  tell(hintText(), cell.hovered?.label);
  ui.swipe.hidden = state !== 'held';
}

export const olympics: Mode = {
  root, hud: $('hud-olympics'), start, stop: clear, update, resize, down, move, up, cancel,
};
if (import.meta.env.DEV) {
  Object.assign(window, {
    olympics: { update, autoStep, toss, camera, get stations() { return cell.stations; }, oht, get crew() { return crew; }, robot, get state() { return { state, ports: cell.stations.map((s) => s.state), loaded: robot.loaded, busy: cell.busy, total, best, injured: crew?.injured, left }; } },
  });
}
