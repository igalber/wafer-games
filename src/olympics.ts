import * as THREE from 'three';
import { sfx } from './audio';
import { Crew } from './crew';
import { CEILING, HALF_WIDTH, makeBestMarker, UNITS_PER_M } from './fab';
import { launch, LOFTED, stepFlight } from './flight';
import { DOCK_X, PORT_Y } from './foup';
import { Traffic } from './oht';
import { HAND, HOME_R, Robot } from './robot';
import { $, aimSun, camera, canvas, castFrom, type Mode, powerOf, readNumber, readSwipe, type Sample, sampleOf, saveNumber, setMood, shared, TAP_PX } from './stage';
import { shareResult } from './share';
import { Station } from './station';
import { cancelTweens, easeIn, updateTweens, wait } from './tween';
import { Debris, Wafer, WAFER_R } from './wafer';

/* Olympics: one wafer at a time, thrown for distance. */

const ui = {
  ...shared, best: $('far-best'), left: $('left'), total: $('total'),
  distance: $('distance'), result: $('result'), injured: $('injured'), injuredStat: $('injured-stat'),
  lot: $('lot'), lotText: $('lot-text'),
};
const root = new THREE.Group();
const robot = new Robot();
const marker = makeBestMarker();
const traffic = new Traffic(4.35, -7.2);
root.add(robot.root, marker, traffic.root);
let crew: Crew;
let station: Station;

/* ---------- State ---------- */
/** port: the next step is a tap on the FOUP or a wafer, depending on the station; done: the result of the lot is on screen. */
type State = 'busy' | 'port' | 'held' | 'flying' | 'landed' | 'done';
let state: State = 'busy';
/** Shown while busy; the other states have hints of their own. */
let note = '';
let held: Wafer | null = null;
let hovered: Wafer | null = null;
let slowmo = 0;
let total = 0;
let lotBest = 0;
let lotInjured = 0;
/** Whether the lot has set the best distance. */
let lotRecord = false;
/** Metres taken off the lot total for hitting someone; the throw itself scores nothing. */
const INJURY_PENALTY = 20;
const velocity = new THREE.Vector3();
let debris: Debris[] = [];
const BEST_KEY = 'wafer-games.best';
let best = readNumber(BEST_KEY);
const metres = (m: number) => `${m.toFixed(1).replace('-', '\u2212')} m`;

const views = {
  load: [new THREE.Vector3(2.2, 4.4, 9.5), new THREE.Vector3(-2.7, 3.7, 0)],
  port: [new THREE.Vector3(0.5, 4.1, 4), new THREE.Vector3(-3.6, 2.3, 0)],
  // High enough to see who is in the corridor before throwing.
  aim: [new THREE.Vector3(0, 5.2, 2.6), new THREE.Vector3(0, 2.14, -7.4)],
};
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
const wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3();
function view(name: keyof typeof views) {
  wantPos.copy(views[name][0]);
  wantLook.copy(views[name][1]);
}

function refresh() {
  ui.best.textContent = metres(best);
  ui.total.textContent = metres(total);
  ui.left.textContent = String(station.foup.remaining + (held ? 1 : 0));
  ui.injured.textContent = String(crew.injured);
  ui.injuredStat.hidden = !crew.injured;
  marker.visible = best > 0;
  marker.position.z = -best * UNITS_PER_M;
}
function hintText() {
  if (state === 'busy') return note;
  if (state === 'held') return 'Swipe up to toss: faster for distance, longer for height. Mind the people';
  if (state !== 'port') return '';
  if (hovered) return hovered.label;
  return { load: 'Tap the FOUP to load it', closed: 'Tap the FOUP to open it', open: 'Tap a wafer', busy: '', empty: '' }[station.state];
}
function clear() {
  cancelTweens(); // Abandons every running sequence.
  if (station) {
    station.dispose();
    crew.root.removeFromParent();
  }
  if (held) held.removeFromParent();
  for (const d of debris) d.dispose();
  debris = [];
  held = hovered = swipe = null;
  robot.reset();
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
  station = new Station(0);
  crew = new Crew();
  root.add(station.root, station.rail, crew.root);
  best = readNumber(BEST_KEY);
  view('load');
  camPos.copy(wantPos);
  camLook.copy(wantLook);
  newLot();
}
function newLot() {
  total = lotBest = lotInjured = 0;
  lotRecord = false;
  state = 'port';
  refresh();
}
async function pick(index: number) {
  const slot = station.foup.slots[index];
  const wafer = slot?.wafer;
  if (!wafer) return;
  state = 'busy';
  note = wafer.label;
  hovered = null;
  wafer.position.x = 0;
  const z = PORT_Y + slot.y;
  sfx.servo(0.7);
  await robot.move({ theta: station.theta, z: z - 0.05 }, 0.7);
  sfx.servo(0.5);
  await robot.move({ r0: -DOCK_X - HAND }, 0.5);
  await robot.move({ z }, 0.15);
  robot.arms[0].grip.attach(wafer);
  slot.wafer = null;
  held = wafer;
  sfx.servo(0.5);
  await robot.move({ r0: HOME_R }, 0.5);
  view('aim');
  sfx.servo(0.7);
  await robot.move({ theta: 0, z: 2.6 }, 0.7);
  sfx.chime();
  state = 'held';
}
async function toss(power: number, loft: number, aim: number) {
  const wafer = held!;
  state = 'busy';
  note = '';
  await robot.move({ r0: 0.05 }, 0.12);
  sfx.whoosh();
  await robot.move({ r0: 2.5 }, 0.13, easeIn);
  root.attach(wafer);
  // The corridor is long and narrow, so the swipe angle counts for little.
  launch(velocity, power, loft, aim * 0.12, LOFTED);
  ui.distance.hidden = false;
  state = 'flying';
  void robot.move({ r0: HOME_R }, 0.6);
}
/** victim is where the person hit by the wafer stood, if anyone was. */
async function smash(normal: THREE.Vector3, what: string, victim?: THREE.Vector3) {
  const wafer = held!;
  held = null;
  state = 'landed';
  const d = Math.max(0, -wafer.position.z / UNITS_PER_M);
  const pile = new Debris(wafer, velocity, normal, 60);
  wafer.removeFromParent();
  root.add(pile.group);
  debris.push(pile);
  if (debris.length > 3) debris.shift()!.dispose();
  sfx.shatter();
  slowmo = 0.7;
  total += victim ? -INJURY_PENALTY : d;
  if (victim) {
    lotInjured++;
    sfx.injury();
    document.body.classList.add('grief');
  } else lotBest = Math.max(lotBest, d);
  const record = !victim && d > best;
  if (record) {
    best = d;
    lotRecord = true;
    saveNumber(BEST_KEY, d);
  }
  ui.distance.textContent = metres(victim ? -INJURY_PENALTY : d);
  ui.result.hidden = false;
  ui.result.textContent = record ? `New best. ${what}` : what;
  refresh();
  if (victim) {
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
  if (station.foup.remaining) {
    view('port');
    state = 'port';
    return;
  }
  view('load');
  state = 'done';
  ui.lotText.textContent = `${lotRecord ? 'New best throw' : 'Longest throw'}: ${metres(lotBest)}. Lot total: ${metres(total)}${lotInjured ? `, with ${lotInjured} injured` : ''}.`;
  ui.lot.hidden = false;
}
async function nextLot() {
  if (state !== 'done') return;
  state = 'busy';
  note = '';
  ui.lot.hidden = true;
  await station.swap();
  crew.staff();
  newLot();
}

$('next-lot').addEventListener('click', () => void nextLot());
$('lot-share').addEventListener('click', () => void shareResult({
  mode: 'Wafer toss Olympics', label: 'Longest throw', value: metres(lotBest), record: lotRecord, color: '#7cc8fa',
  stats: [['High score', metres(best)], ['Lot total', metres(total)], ['People injured', String(lotInjured)]],
  eye: new THREE.Vector3(0, 4.4, -3), look: new THREE.Vector3(0, 1.8, -16),
}, `I tossed a wafer ${metres(lotBest)} down the fab in Wafer Games. Can you beat that?`));

/* ---------- Input ---------- */
let swipe: Sample[] | null = null;

function slotAt(e: PointerEvent) {
  const { slots } = station.foup;
  const hit = castFrom(e.clientX, e.clientY).intersectObjects(slots.filter((s) => s.wafer).map((s) => s.hit), false)[0]?.object;
  return slots.findIndex((s) => s.hit === hit);
}
/** Moves the FOUP along, or picks the wafer in the given slot. */
function advance(slot: () => number) {
  if (station.state === 'load') void station.load().then(() => view('port'));
  else if (station.state === 'closed') void station.open();
  else if (station.state === 'open') void pick(slot());
}
function down(e: PointerEvent) { swipe = [sampleOf(e)]; }
function move(e: PointerEvent) {
  swipe?.push(sampleOf(e));
  if (e.pointerType !== 'mouse') return;
  hovered = null;
  let over = false;
  if (state === 'port' && station.state === 'open') {
    hovered = station.foup.slots[slotAt(e)]?.wafer ?? null;
    over = !!hovered;
  } else if (state === 'port' && station.state !== 'busy') over = overFoup(e);
  canvas.style.cursor = over ? 'pointer' : state === 'held' ? 'grab' : 'default';
}
const overFoup = (e: PointerEvent) => castFrom(e.clientX, e.clientY).intersectObject(station.foup.hit, false).length > 0;
function up(e: PointerEvent) {
  if (!swipe) return;
  const { dx, dy, speed } = readSwipe(swipe, sampleOf(e));
  swipe = null;
  if (state === 'held') {
    if (dy > -Math.max(TAP_PX, innerHeight * 0.07)) return;
    void toss(powerOf(speed), THREE.MathUtils.clamp(-dy / innerHeight / 0.7, 0, 1), Math.atan2(dx, -dy));
  } else if (state === 'port' && (station.state === 'open' || overFoup(e))) advance(() => slotAt(e));
}
function cancel() { swipe = null; }
function key(k: string) {
  if (k !== ' ' && k !== 'Enter') return;
  if (state === 'port') advance(() => station.foup.slots.findLastIndex((s) => s.wafer));
  else if (state === 'done') void nextLot();
  else if (state === 'held') void toss(0.6 + Math.random() * 0.3, 0.3 + Math.random() * 0.4, 0);
}

/* ---------- Loop ---------- */
function fly(dt: number) {
  const w = held!;
  const p = w.position;
  stepFlight(p, velocity, dt);
  w.rotateY(13 * dt);
  ui.distance.textContent = metres(Math.max(0, -p.z / UNITS_PER_M));
  wantPos.set(p.x * 0.7, Math.min(p.y + 2.5, CEILING - 0.6), p.z + 5.2);
  wantLook.set(p.x, p.y - 0.4, p.z - 5);
  const victim = crew.hit(p, velocity);
  if (victim) {
    void smash(new THREE.Vector3(-velocity.x, 0, -velocity.z).normalize(), 'You hurt someone. This throw does not count', victim);
  } else if (traffic.hit(p)) {
    void smash(new THREE.Vector3(0, -1, 0), 'Hit an overhead carrier');
  } else if (p.y <= 0.03) {
    p.y = 0.03;
    void smash(new THREE.Vector3(0, 1, 0), 'Shattered on the floor');
  } else if (p.y >= CEILING - 0.1) {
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
  crew.update(slow, camera.position);
  traffic.update(dt);
  station.update(dt);
  if (station.state === 'open') for (const { wafer } of station.foup.slots) {
    if (wafer && wafer !== held) wafer.position.x = THREE.MathUtils.damp(wafer.position.x, wafer === hovered ? 0.3 : 0, 14, dt);
  }
  const follow = 1 - Math.exp(-(state === 'flying' ? 14 : 4) * dt);
  camPos.lerp(wantPos, follow);
  camLook.lerp(wantLook, follow);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
  aimSun(camLook.x, camLook.z);
  const hint = hintText();
  if (ui.hint.textContent !== hint) ui.hint.textContent = hint;
  ui.swipe.hidden = state !== 'held';
}

export const olympics: Mode = {
  root, hud: $('hud-olympics'), start, stop: clear, update, resize: () => {}, down, move, up, cancel, key,
};
if (import.meta.env.DEV) {
  Object.assign(window, {
    olympics: { update, key, camera, get station() { return station; }, get state() { return { state, station: station.state, total, best, injured: crew.injured, left: station.foup.remaining }; } },
  });
}
