import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { setMuted, sfx, unlockAudio } from './audio';
import { BLAST_R, reward, UPGRADES, type UpgradeId, wavePlan } from './balance';
import { HALF_WIDTH, makeFab } from './fab';
import { launch, stepFlight } from './flight';
import { DOCK_X, PORT_Y } from './foup';
import { Traffic } from './oht';
import { ARM_GAP, HAND, HOME_R, HOME_Z, Robot } from './robot';
import { MAX_STATIONS, Station } from './station';
import { cancelTweens, easeIn, updateTweens, wait } from './tween';
import { Debris, Wafer, WAFER_R } from './wafer';
import { explode, Weapons } from './weapons';
import { type Cause, REACH, turn, type Zombie, Zombies } from './zombies';

const $ = (id: string) => document.getElementById(id)!;
const ui = {
  wave: $('wave'), score: $('score'), cash: $('cash'), best: $('best'), hint: $('hint'), swipe: $('swipe'),
  mute: $('mute'), banner: $('banner'), pops: $('pops'), flash: $('flash'),
  laser: $('laser') as HTMLButtonElement, xray: $('xray') as HTMLButtonElement,
  shop: $('shop'), shopTitle: $('shop-title'), shopCash: $('shop-cash'), items: $('items'), next: $('next'),
  over: $('over'), overText: $('over-text'), again: $('again'),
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
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 26, bottom: -22, far: 60 });
sun.position.set(6, 24, -4);
sun.target.position.set(0, 0, -16);
scene.add(sun, sun.target);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
const robot = new Robot();
const zombies = new Zombies();
const traffic = new Traffic();
const weapons = new Weapons(zombies, kill);
/** Shows where a swipe will send the wafer. */
const aimLine = new THREE.Mesh(
  new THREE.PlaneGeometry(0.35, 60).rotateX(-Math.PI / 2).translate(0, 0.05, -33),
  new THREE.MeshBasicMaterial({ color: 0xffc247, transparent: true, opacity: 0.45, depthWrite: false }),
);
aimLine.visible = false;
scene.add(zombies.root, traffic.root, makeFab(), robot.root, weapons.root, aimLine);

/* ---------- State ---------- */
/** ready: before the first wafer is picked, no zombies yet; shop: between waves. */
type Phase = 'ready' | 'wave' | 'cleared' | 'shop' | 'over';
let phase: Phase = 'ready';
let wave = 1;
let toSpawn = 0, spawnIn = 0;
let score = 0, cash = 0, kills = 0;
let owned: Record<UpgradeId, number>;
let stations: Station[] = [];
let robotBusy = false;
let queued: { station: Station; slot: number } | null = null;
let hovered: Wafer | null = null;
let shake = 0;
type Flight = { wafer: Wafer; v: THREE.Vector3 };
let flights: Flight[] = [];
let debris: Debris[] = [];
const MAX_DEBRIS = 5;
const BEST_KEY = 'wafer-games.best-score';
const readBest = () => {
  try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; }
};
let best = readBest();

function refresh() {
  ui.wave.textContent = String(wave);
  ui.score.textContent = String(score);
  ui.cash.textContent = ui.shopCash.textContent = `$${cash}`;
  ui.best.textContent = String(Math.max(best, score));
}
function banner(text: string) {
  ui.banner.textContent = text;
  ui.banner.classList.remove('show');
  void ui.banner.offsetWidth; // Restarts the animation.
  ui.banner.classList.add('show');
}
function hintText() {
  if (phase === 'shop' || phase === 'over' || phase === 'cleared') return '';
  if (hovered) return hovered.label;
  if (!robotBusy && robot.loaded >= 0) {
    if (robot.arms[robot.loaded].wafer!.golden) return 'Golden wafer! Swipe at a crowd';
    return wave === 1 ? 'Swipe toward a zombie: faster flies farther' : '';
  }
  if (wave > 1 || robotBusy) return '';
  const has = (s: Station['state']) => stations.some((st) => st.state === s);
  if (has('open')) return phase === 'ready' ? 'Tap a wafer. The zombies come once you hold one' : 'Tap a wafer';
  if (has('closed')) return 'Tap the FOUP to open it';
  if (has('load')) return 'Tap the FOUP to load it';
  return '';
}

/* ---------- Game flow ---------- */
function addStation() {
  const s = new Station(stations.length, () => owned.gold > 0);
  stations.push(s);
  scene.add(s.root, s.rail);
}
function reset() {
  cancelTweens(); // Abandons every running sequence.
  for (const s of stations) s.dispose();
  for (const f of flights) f.wafer.removeFromParent();
  for (const d of debris) d.dispose();
  stations = [];
  flights = [];
  debris = [];
  zombies.clear();
  robot.reset();
  weapons.reset();
  owned = { port: 0, arm: 0, laser: 0, xray: 0, gold: 0 };
  robotBusy = false;
  queued = hovered = null;
  score = cash = kills = toSpawn = 0;
  wave = 1;
  phase = 'ready';
  ui.over.hidden = ui.shop.hidden = true;
  document.body.classList.remove('lost');
  addStation();
  refresh();
}
function startWave() {
  phase = 'wave';
  toSpawn = wavePlan(wave).count;
  spawnIn = 0.5;
  ui.shop.hidden = true;
  banner(`Wave ${wave}`);
  sfx.alarm();
  refresh();
}
function runWave(dt: number) {
  const plan = wavePlan(wave);
  spawnIn -= dt;
  if (toSpawn > 0 && spawnIn <= 0 && zombies.spawn(plan.speed)) {
    toSpawn--;
    spawnIn = plan.interval * (0.6 + Math.random() * 0.8);
    if (Math.random() < 0.4) sfx.groan();
  }
  const reached = zombies.walking.find((z) => z.distance < REACH);
  if (reached) gameOver();
  else if (!toSpawn && !zombies.walking.length) void clearWave();
}
async function clearWave() {
  phase = 'cleared';
  banner(`Wave ${wave} cleared`);
  sfx.chime();
  await wait(1.6);
  phase = 'shop';
  ui.shopTitle.textContent = `Wave ${wave} cleared`;
  wave++;
  ui.next.textContent = `Start wave ${wave}`;
  drawShop();
  ui.shop.hidden = false;
  refresh();
}
function gameOver() {
  phase = 'over';
  weapons.laser.burst = 0;
  swipe = null;
  aimLine.visible = false;
  shake = 0.6;
  sfx.over();
  document.body.classList.add('lost');
  const record = score > best;
  if (record) {
    best = score;
    try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* storage may be blocked */ }
  }
  ui.overText.textContent = `${record ? 'New best score' : 'Score'}: ${score}. You dropped ${kills} ${kills === 1 ? 'zombie' : 'zombies'} and fell in wave ${wave}.`;
  refresh();
  void wait(1.8).then(() => { ui.over.hidden = false; });
}

/* ---------- Upgrades ---------- */
function drawShop() {
  ui.items.replaceChildren(...UPGRADES.map((u) => {
    const level = owned[u.id], price = u.prices[level];
    const b = document.createElement('button');
    b.type = 'button';
    b.disabled = price === undefined || price > cash;
    const add = (tag: string, text: string) => {
      const e = document.createElement(tag);
      e.textContent = text;
      b.append(e);
    };
    add('b', u.id === 'port' ? `${u.name} (${level + 1} of ${MAX_STATIONS})` : u.name);
    add('em', price === undefined ? 'Owned' : `$${price}`);
    add('span', u.about);
    b.classList.toggle('owned', price === undefined);
    b.addEventListener('click', () => buy(u.id));
    return b;
  }));
}
function buy(id: UpgradeId) {
  const price = UPGRADES.find((u) => u.id === id)!.prices[owned[id]];
  if (phase !== 'shop' || price === undefined || price > cash) return;
  cash -= price;
  owned[id]++;
  sfx.buy();
  if (id === 'port') addStation();
  else if (id === 'arm') robot.dual = true;
  else if (id === 'laser') weapons.laser.root.visible = true;
  else if (id === 'xray') weapons.xray.root.visible = true;
  else for (const s of stations) s.foup.gild();
  refresh();
  drawShop();
}

/* ---------- Zombies going down ---------- */
const v3 = new THREE.Vector3();
function kill(z: Zombie, cause: Cause, dir?: THREE.Vector2) {
  const points = reward(z.distance);
  zombies.drop(z, dir ?? new THREE.Vector2(z.position.x, z.position.z), cause);
  kills++;
  score += points;
  cash += points;
  sfx.down();
  v3.copy(z.position).setY(5.4).project(camera);
  const pop = document.createElement('i');
  pop.textContent = `+${points}`;
  pop.style.left = `${(v3.x + 1) * 50}%`;
  pop.style.top = `${(1 - v3.y) * 50}%`;
  pop.addEventListener('animationend', () => pop.remove());
  ui.pops.append(pop);
  refresh();
}
function flash(color: string) {
  ui.flash.style.background = color;
  ui.flash.animate([{ opacity: 0.55 }, { opacity: 0 }], { duration: 450, easing: 'ease-out' });
}
function fire(which: 'laser' | 'xray') {
  if (phase !== 'wave') return;
  if (which === 'laser') {
    if (weapons.fireLaser()) sfx.laser(weapons.laser.burst);
  } else if (weapons.fireXray()) {
    sfx.xray();
    flash('#9fefff');
  }
}

/* ---------- Robot ---------- */
/** Loads the tapped wafer, and with a second free arm the next one down from the top as well. */
async function pick(station: Station, slot: number) {
  if (robotBusy) {
    queued = { station, slot };
    return;
  }
  if (station.state !== 'open' || robot.free < 0) return;
  robotBusy = true;
  hovered = null;
  const { foup } = station;
  sfx.servo(0.45);
  let next = foup.slots[slot]?.wafer ? slot : foup.slots.findLastIndex((s) => s.wafer);
  for (let first = true; next >= 0 && robot.free >= 0; first = false) {
    const arm = robot.free;
    const from = foup.slots[next];
    const wafer = from.wafer!;
    const z = PORT_Y + from.y - arm * ARM_GAP;
    const reach = arm ? 'r1' : 'r0';
    await robot.move({ theta: station.theta, z: z - 0.05 }, first ? 0.42 : 0.15);
    await robot.move({ [reach]: -DOCK_X - HAND }, 0.26);
    await robot.move({ z }, 0.06);
    wafer.position.x = 0;
    robot.arms[arm].grip.attach(wafer);
    from.wafer = null;
    robot.arms[arm].wafer = wafer;
    await robot.move({ [reach]: HOME_R }, 0.26);
    next = foup.slots.findLastIndex((s) => s.wafer);
  }
  if (next < 0) void station.swap();
  await robot.move({ theta: 0, z: HOME_Z }, 0.4);
  robotBusy = false;
  if (phase === 'ready') startWave();
  runQueue();
}
function runQueue() {
  const q = queued;
  queued = null;
  if (q) void pick(q.station, q.slot);
}
/** Nudges the throw onto a zombie that is nearly in line. */
function assist(yaw: number) {
  let off = 0.08;
  let result = yaw;
  for (const z of zombies.walking) {
    if (!z.exposed) continue;
    const d = turn(yaw, Math.atan2(z.position.x, -z.position.z));
    if (Math.abs(d) < Math.abs(off)) { off = d; result = yaw + d; }
  }
  return result;
}
async function toss(power: number, loft: number, aim: number) {
  const i = robot.loaded;
  if (robotBusy || i < 0) return;
  robotBusy = true;
  const arm = robot.arms[i];
  const reach = i ? 'r1' : 'r0';
  const yaw = assist(aim);
  await robot.move({ theta: -yaw, [reach]: 0.05 }, 0.1);
  sfx.whoosh();
  await robot.move({ [reach]: 2.5 }, 0.1, easeIn);
  const wafer = arm.wafer!;
  arm.wafer = null;
  scene.attach(wafer);
  const v = new THREE.Vector3();
  launch(v, power, loft, yaw);
  flights.push({ wafer, v });
  void robot.move({ [reach]: HOME_R }, 0.3);
  robotBusy = false;
  runQueue();
}
function shatter({ wafer, v }: Flight, normal: THREE.Vector3) {
  const pile = new Debris(wafer, v, normal);
  wafer.removeFromParent();
  scene.add(pile.group);
  debris.push(pile);
  if (debris.length > MAX_DEBRIS) debris.shift()!.dispose();
  sfx.shatter();
  if (!wafer.golden) return;
  const at = wafer.position;
  sfx.boom();
  shake = 0.5;
  explode(scene, at.clone(), BLAST_R);
  if (phase === 'over') return;
  for (const z of [...zombies.walking]) {
    const dir = new THREE.Vector2(z.position.x - at.x, z.position.z - at.z);
    if (dir.length() < BLAST_R) kill(z, 'blast', dir);
  }
}
/** Returns whether the wafer is still in the air. */
function fly(f: Flight, dt: number) {
  const p = f.wafer.position;
  stepFlight(p, f.v, dt);
  f.wafer.rotateY(13 * dt);
  const victim = phase === 'over' ? undefined : zombies.touching(p);
  if (victim) {
    kill(victim, 'wafer', new THREE.Vector2(f.v.x, f.v.z));
    shatter(f, new THREE.Vector3(-f.v.x, 0, -f.v.z).normalize());
  } else if (p.y <= 0.03) {
    p.y = 0.03;
    shatter(f, new THREE.Vector3(0, 1, 0));
  } else if (Math.abs(p.x) > HALF_WIDTH - WAFER_R) {
    shatter(f, new THREE.Vector3(-Math.sign(p.x), 0, 0));
  } else return true;
  return false;
}

/* ---------- Input ---------- */
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function castFrom(x: number, y: number) {
  ndc.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
  ray.setFromCamera(ndc, camera);
}
function stationAt(e: PointerEvent) {
  castFrom(e.clientX, e.clientY);
  const hit = ray.intersectObjects(stations.map((s) => s.foup.hit), false)[0]?.object;
  return stations.find((s) => s.foup.hit === hit);
}
/** Slot of the wafer under the pointer, or -1. The ray must be set. */
function slotUnderRay({ foup }: Station) {
  const hit = ray.intersectObjects(foup.slots.filter((s) => s.wafer).map((s) => s.hit), false)[0]?.object;
  return foup.slots.findIndex((s) => s.hit === hit);
}
function tap(station: Station, slot: number) {
  if (station.state === 'load') void station.load();
  else if (station.state === 'closed') void station.open();
  else if (station.state === 'open') void pick(station, slot);
}
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -HOME_Z);
function groundAt(x: number, y: number) {
  castFrom(x, y);
  return ray.ray.intersectPlane(plane, new THREE.Vector3());
}
const MAX_YAW = 1.05;
/**
 * Heading for a swipe in pixels. A straight line on the floor is a straight line on screen, so the swipe is laid
 * from the robot's place on screen and read back as a direction on the floor: the wafer goes where the finger points.
 */
function headingOf(dx: number, dy: number) {
  v3.set(0, HOME_Z, 0).project(camera);
  const k = (innerHeight * 0.08) / Math.max(1, Math.hypot(dx, dy));
  const p = groundAt((v3.x + 1) * 0.5 * innerWidth + dx * k, (1 - v3.y) * 0.5 * innerHeight + dy * k);
  return p ? THREE.MathUtils.clamp(Math.atan2(p.x, -p.z), -MAX_YAW, MAX_YAW) : 0;
}

type Sample = { x: number; y: number; t: number };
let swipe: Sample[] | null = null;
const TAP_PX = 14;

canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary) return;
  unlockAudio();
  canvas.setPointerCapture(e.pointerId);
  swipe = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
  if (weapons.laser.burst > 0) weapons.steer = groundAt(e.clientX, e.clientY);
});
canvas.addEventListener('pointermove', (e) => {
  if (!e.isPrimary) return;
  if (swipe) {
    swipe.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (weapons.laser.burst > 0) weapons.steer = groundAt(e.clientX, e.clientY);
    const dx = e.clientX - swipe[0].x, dy = e.clientY - swipe[0].y;
    aimLine.visible = phase !== 'over' && robot.loaded >= 0 && dy < -TAP_PX;
    if (aimLine.visible) aimLine.rotation.y = -headingOf(dx, dy);
    return;
  }
  if (e.pointerType !== 'mouse' || phase === 'over') return;
  const s = stationAt(e);
  hovered = s?.state === 'open' ? s.foup.slots[slotUnderRay(s)]?.wafer ?? null : null;
  canvas.style.cursor = s && s.state !== 'busy' ? 'pointer' : robot.loaded >= 0 ? 'grab' : 'default';
});
canvas.addEventListener('pointercancel', () => {
  swipe = null;
  aimLine.visible = false;
});
canvas.addEventListener('pointerup', (e) => {
  if (!e.isPrimary || !swipe) return;
  const path = swipe;
  swipe = null;
  aimLine.visible = false;
  if (phase === 'over') return;
  const end = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  const dx = end.x - path[0].x, dy = end.y - path[0].y;
  if (Math.hypot(dx, dy) < TAP_PX) {
    const s = stationAt(e);
    if (s) tap(s, slotUnderRay(s));
    return;
  }
  if (dy > -TAP_PX) return;
  // Speed over the last moments of the swipe, in screen heights per second.
  const recent = path.find((p) => end.t - p.t < 160);
  const a = recent && end.t - recent.t > 20 ? recent : path[0];
  const speed = Math.hypot(end.x - a.x, end.y - a.y) / innerHeight / Math.max(0.016, (end.t - a.t) / 1000);
  const { clamp } = THREE.MathUtils;
  void toss(clamp((speed - 0.3) / 3, 0, 1), clamp(Math.hypot(dx, dy) / innerHeight / 0.7, 0, 1), headingOf(dx, dy));
});
for (const which of ['laser', 'xray'] as const) {
  ui[which].addEventListener('click', () => {
    unlockAudio();
    fire(which);
    ui[which].blur();
  });
}
ui.next.addEventListener('click', () => {
  unlockAudio();
  if (phase === 'shop') startWave();
});
ui.again.addEventListener('click', reset);

/** The next sensible step: toss at the nearest zombie, or move a FOUP along. */
function autoStep() {
  if (robot.loaded >= 0) {
    if (robotBusy) return;
    const z = zombies.walking.filter((o) => o.exposed).sort((a, b) => a.distance - b.distance)[0];
    if (z) void toss(THREE.MathUtils.clamp(z.distance / 80, 0.15, 1), 0.5, Math.atan2(z.position.x, -z.position.z));
    return;
  }
  for (const state of ['open', 'closed', 'load'] as const) {
    const s = stations.find((o) => o.state === state);
    if (s) return tap(s, -1);
  }
}
addEventListener('keydown', (e) => {
  if (e.repeat || e.target instanceof HTMLButtonElement || phase === 'over' || phase === 'shop') return;
  if (e.key === '1') fire('laser');
  else if (e.key === '2') fire('xray');
  else if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    unlockAudio();
    autoStep();
  }
});
let muted = false;
ui.mute.addEventListener('click', () => {
  muted = !muted;
  setMuted(muted);
  ui.mute.textContent = muted ? 'Unmute' : 'Mute';
  ui.mute.setAttribute('aria-pressed', String(muted));
});

/* ---------- Loop ---------- */
const eye = new THREE.Vector3(), look = new THREE.Vector3();
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  const portrait = camera.aspect < 0.8;
  camera.fov = portrait ? 68 : 50;
  // Behind the robot and just under the hoist rails; far enough back to keep the side ports in view.
  eye.set(0, 7.3, portrait ? 18 : 12.5);
  look.set(0, portrait ? 3.4 : 2.6, -9);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

function update(dt: number) {
  updateTweens(dt);
  if (phase === 'wave') runWave(dt);
  zombies.update(dt);
  weapons.update(dt);
  for (let i = 0; i < 4; i++) flights = flights.filter((f) => fly(f, dt / 4));
  for (const d of debris) d.update(dt);
  for (const s of stations) {
    s.update(dt);
    if (s.state === 'open') for (const { wafer } of s.foup.slots) {
      if (wafer) wafer.position.x = THREE.MathUtils.damp(wafer.position.x, wafer === hovered ? 0.3 : 0, 14, dt);
    }
  }
  traffic.update(dt);
  shake = Math.max(0, shake - dt);
}
function drawHud() {
  const hint = hintText();
  if (ui.hint.textContent !== hint) ui.hint.textContent = hint;
  ui.swipe.hidden = !(wave === 1 && phase === 'wave' && !kills && !robotBusy && robot.loaded >= 0 && !swipe);
  for (const which of ['laser', 'xray'] as const) {
    const t = weapons[which], b = ui[which];
    b.hidden = !t.owned || phase === 'over' || phase === 'shop';
    b.disabled = !t.ready;
    b.style.setProperty('--charge', String(1 - t.cool / t.reload));
  }
}

reset();
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(Math.max(0, now - last) / 1000, 0.05);
  last = now;
  update(dt);
  drawHud();
  camera.position.copy(eye);
  if (shake > 0) camera.position.add(v3.randomDirection().multiplyScalar(shake * 0.5));
  camera.lookAt(look);
  renderer.render(scene, camera);
});

// Lets a script play faster than real time, to check the balance and take screenshots.
if (import.meta.env.DEV) {
  Object.assign(window, {
    game: {
      update, camera, eye, look, autoStep, toss, fire, buy, startWave, reset, robot, weapons, zombies, owned: () => owned,
      get stations() { return stations; },
      get state() { return { phase, wave, score, cash, kills, toSpawn, walking: zombies.walking.length }; },
      set cash(n: number) { cash = n; refresh(); },
      set wave(n: number) { wave = n; refresh(); },
    },
  });
}
