import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { setMuted, sfx, unlockAudio } from './audio';
import { Crew } from './crew';
import { CEILING, HALF_WIDTH, makeBestMarker, makeFab, UNITS_PER_M } from './fab';
import { launch, stepFlight } from './flight';
import { DOCK_X, Foup, Hoist, makeLoadPort, PORT_Y } from './foup';
import { Traffic } from './oht';
import { HAND, HOME_R, Robot } from './robot';
import { easeIn, updateTweens, wait } from './tween';
import { Debris, Wafer, WAFER_R } from './wafer';

const $ = (id: string) => document.getElementById(id)!;
const ui = {
  best: $('best'), left: $('left'), total: $('total'), hint: $('hint'),
  distance: $('distance'), result: $('result'), swipe: $('swipe'), mute: $('mute'),
  injured: $('injured'), injuredStat: $('injured-stat'),
};

/* ---------- Scene ---------- */
const canvas = $('scene') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x22303b);
scene.fog = new THREE.Fog(0x22303b, 50, 260);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
scene.add(new THREE.HemisphereLight(0xeaf4ff, 0x50606c, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.7);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, far: 30 });
scene.add(sun, sun.target);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
const robot = new Robot();
const hoist = new Hoist();
const marker = makeBestMarker();
const crew = new Crew();
const traffic = new Traffic();
scene.add(crew.root, traffic.root, makeFab(), makeLoadPort(), robot.root, hoist.root, marker);

/* ---------- State ---------- */
type State = 'busy' | 'load' | 'closed' | 'open' | 'held' | 'flying' | 'landed';
let state: State = 'busy';
let foup: Foup;
let lot = 0;
let held: Wafer | null = null;
let hovered: Wafer | null = null;
let slowmo = 0;
let total = 0;
let lotBest = 0;
let lotInjured = 0;
/** Metres taken off the lot total for hitting someone; the throw itself scores nothing. */
const INJURY_PENALTY = 20;
const velocity = new THREE.Vector3();
const debris: Debris[] = [];
const BEST_KEY = 'wafer-games.best';
const readBest = () => {
  try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; }
};
let best = readBest();
const metres = (m: number) => `${m.toFixed(1).replace('-', '\u2212')} m`;

const views = {
  load: [new THREE.Vector3(2.2, 4.4, 9.5), new THREE.Vector3(-2.7, 3.7, 0)],
  port: [new THREE.Vector3(0.5, 4.1, 4), new THREE.Vector3(-3.6, 2.3, 0)],
  // High enough to see who is in the corridor before throwing.
  aim: [new THREE.Vector3(0, 5.2, 2.6), new THREE.Vector3(0, 2.14, -7.4)],
};
const camPos = views.load[0].clone(), camLook = views.load[1].clone();
const wantPos = camPos.clone(), wantLook = camLook.clone();
function view(name: keyof typeof views) {
  wantPos.copy(views[name][0]);
  wantLook.copy(views[name][1]);
}

function refresh() {
  ui.best.textContent = metres(best);
  ui.total.textContent = metres(total);
  ui.left.textContent = String(foup.remaining + (held ? 1 : 0));
  ui.injured.textContent = String(crew.injured);
  ui.injuredStat.hidden = !crew.injured;
  marker.visible = best > 0;
  marker.position.z = -best * UNITS_PER_M;
}
function setState(s: State, hint = '') {
  state = s;
  ui.hint.textContent = hint;
  ui.swipe.hidden = s !== 'held';
  canvas.style.cursor = 'default';
}

/* ---------- Sequence ---------- */
async function newLot() {
  setState('busy');
  view('load');
  foup = new Foup(lot++);
  scene.add(foup.root);
  crew.staff();
  total = lotBest = lotInjured = 0;
  refresh();
  await hoist.arrive(foup);
  setState('load', 'Tap the FOUP to load it');
}
async function loadFoup() {
  setState('busy');
  sfx.servo(1.2);
  await hoist.lower(foup);
  sfx.clunk();
  view('port');
  await foup.dock(true);
  sfx.clunk();
  setState('closed', 'Tap the FOUP to open it');
}
async function openFoup() {
  setState('busy');
  sfx.clunk();
  await foup.open();
  sfx.chime();
  setState('open', 'Tap a wafer');
}
async function pick(index: number) {
  const slot = foup.slots[index];
  const wafer = slot?.wafer;
  if (!wafer) return;
  setState('busy', wafer.label);
  hovered = null;
  wafer.position.x = 0;
  const y = PORT_Y + slot.y;
  sfx.servo(0.7);
  await robot.move({ theta: Math.PI / 2, z: y - 0.05 }, 0.7);
  sfx.servo(0.5);
  await robot.move({ r: -DOCK_X - HAND }, 0.5);
  await robot.move({ z: y }, 0.15);
  robot.grip.attach(wafer);
  slot.wafer = null;
  held = wafer;
  sfx.servo(0.5);
  await robot.move({ r: HOME_R }, 0.5);
  view('aim');
  sfx.servo(0.7);
  await robot.move({ theta: 0, z: 2.6 }, 0.7);
  sfx.chime();
  setState('held', 'Swipe up to toss: faster for distance, longer for height. Mind the people');
}
async function toss(power: number, loft: number, aim: number) {
  const wafer = held!;
  setState('busy');
  await robot.move({ r: 0.05 }, 0.12);
  sfx.whoosh();
  await robot.move({ r: 2.5 }, 0.13, easeIn);
  scene.attach(wafer);
  launch(velocity, power, loft, aim);
  ui.distance.hidden = false;
  setState('flying');
  void robot.move({ r: HOME_R }, 0.6);
}
/** victim is where the person hit by the wafer stood, if anyone was. */
async function smash(normal: THREE.Vector3, what: string, victim?: THREE.Vector3) {
  const wafer = held!;
  held = null;
  setState('landed');
  const d = Math.max(0, -wafer.position.z / UNITS_PER_M);
  const pile = new Debris(wafer, velocity, normal);
  wafer.removeFromParent();
  scene.add(pile.group);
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
    try { localStorage.setItem(BEST_KEY, String(d)); } catch { /* storage may be blocked */ }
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
  if (foup.remaining) {
    view('port');
    setState('open', 'Tap a wafer');
    return;
  }
  view('load');
  setState('busy', `Lot finished. Best ${metres(lotBest)}, total ${metres(total)}${lotInjured ? `, injured ${lotInjured}` : ''}`);
  await foup.close();
  await foup.dock(false);
  await hoist.raise(foup);
  await hoist.leave(foup);
  foup.dispose();
  await wait(0.5);
  void newLot();
}

/* ---------- Input ---------- */
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function hitTest(e: PointerEvent, objects: THREE.Object3D[]) {
  ndc.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  ray.setFromCamera(ndc, camera);
  return ray.intersectObjects(objects, false)[0]?.object;
}
function slotAt(e: PointerEvent) {
  const hit = hitTest(e, foup.slots.filter((s) => s.wafer).map((s) => s.hit));
  return foup.slots.findIndex((s) => s.hit === hit);
}
type Sample = { x: number; y: number; t: number };
let swipe: Sample[] | null = null;

canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary) return;
  unlockAudio();
  canvas.setPointerCapture(e.pointerId);
  swipe = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
});
canvas.addEventListener('pointermove', (e) => {
  if (!e.isPrimary) return;
  swipe?.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
  if (e.pointerType !== 'mouse') return;
  hovered = null;
  let over = false;
  if (state === 'open') {
    const i = slotAt(e);
    over = i >= 0;
    hovered = over ? foup.slots[i].wafer : null;
    ui.hint.textContent = hovered ? hovered.label : 'Tap a wafer';
  } else if (state === 'load' || state === 'closed') over = !!hitTest(e, [foup.hit]);
  canvas.style.cursor = over ? 'pointer' : state === 'held' ? 'grab' : 'default';
});
canvas.addEventListener('pointercancel', () => { swipe = null; });
canvas.addEventListener('pointerup', (e) => {
  if (!e.isPrimary || !swipe) return;
  const path = swipe;
  swipe = null;
  const end = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  if (state === 'load' && hitTest(e, [foup.hit])) void loadFoup();
  else if (state === 'closed' && hitTest(e, [foup.hit])) void openFoup();
  else if (state === 'open') void pick(slotAt(e));
  else if (state === 'held') {
    const length = (path[0].y - end.y) / innerHeight;
    // Speed over the last moments of the swipe, in screen heights per second.
    const recent = path.find((p) => end.t - p.t < 160);
    const a = recent && end.t - recent.t > 20 ? recent : path[0];
    const speed = (a.y - end.y) / innerHeight / Math.max(0.016, (end.t - a.t) / 1000);
    if (length < 0.07 || speed <= 0.1) {
      ui.hint.textContent = 'Swipe up from the bottom, and let go while still moving';
      return;
    }
    const { clamp } = THREE.MathUtils;
    void toss(clamp((speed - 0.3) / 3, 0, 1), clamp(length / 0.7, 0, 1), Math.atan2(end.x - path[0].x, path[0].y - end.y));
  }
});
// Keyboard: Space or Enter performs the next step.
addEventListener('keydown', (e) => {
  if ((e.key !== ' ' && e.key !== 'Enter') || e.repeat || e.target === ui.mute) return;
  e.preventDefault();
  unlockAudio();
  if (state === 'load') void loadFoup();
  else if (state === 'closed') void openFoup();
  else if (state === 'open') void pick(foup.slots.findLastIndex((s) => s.wafer));
  else if (state === 'held') void toss(0.6 + Math.random() * 0.3, 0.3 + Math.random() * 0.4, 0);
});
let muted = false;
ui.mute.addEventListener('click', () => {
  muted = !muted;
  setMuted(muted);
  ui.mute.textContent = muted ? 'Unmute' : 'Mute';
  ui.mute.setAttribute('aria-pressed', String(muted));
});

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

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 0.8 ? 68 : 50;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

void newLot();
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(Math.max(0, now - last) / 1000, 0.05);
  last = now;
  updateTweens(dt);
  slowmo = Math.max(0, slowmo - dt);
  for (let i = 0; i < 4 && state === 'flying'; i++) fly(dt / 4);
  const slow = slowmo > 0 ? dt * 0.3 : dt;
  for (const d of debris) d.update(slow);
  crew.update(slow, camera.position);
  traffic.update(dt);
  if (state === 'open') for (const { wafer } of foup.slots) {
    if (wafer) wafer.position.x = THREE.MathUtils.damp(wafer.position.x, wafer === hovered ? 0.3 : 0, 14, dt);
  }

  const follow = 1 - Math.exp(-(state === 'flying' ? 14 : 4) * dt);
  camPos.lerp(wantPos, follow);
  camLook.lerp(wantLook, follow);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
  sun.target.position.set(camLook.x, 0, camLook.z);
  sun.position.set(camLook.x + 4, 14, camLook.z + 5);
  renderer.render(scene, camera);
});
