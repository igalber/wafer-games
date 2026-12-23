import * as THREE from 'three';
import { Beacons } from './alarm';
import { sfx } from './audio';
import { ASSIST, BLAST_R, BOSS_HIT, BOSS_THROW, bossPlan, HOIST_PACE, isBossWave, kindFor, KINDS, LASER, RAM_YIELD, reward, RICOCHET, SERVO_PACE, TOSS_BOOST, waveBonus, wavePlan } from './balance';
import { HALF_WIDTH } from './fab';
import { aimAt, FLAT, launch, stepFlight } from './flight';
import { DOCK_X, PORT_Y } from './foup';
import { Guards, Ionizer } from './guards';
import { Traffic } from './oht';
import { lots } from './lots';
import { gb, progress } from './progress';
import { ARM_GAP, HAND, HOME_R, HOME_Z, Robot } from './robot';
import { $, aimSun, camera, canvas, castFrom, type Mode, powerOf, readNumber, readSwipe, type Sample, sampleOf, saveNumber, setMood, shared, TAP_PX } from './stage';
import { shareResult } from './share';
import { Splats } from './splat';
import { Station } from './station';
import { cancelTweens, easeIn, updateTweens, wait } from './tween';
import { tree } from './tree';
import { Debris, type Wafer, WAFER_R } from './wafer';
import { explode, Weapons } from './weapons';
import { bearing, type Cause, turn, type Zombie, Zombies } from './zombies';

const ui = {
  wave: $('wave'), score: $('score'), ram: $('ram'), best: $('best'), ...shared,
  banner: $('banner'), pops: $('pops'), flash: $('flash'),
  laser: $('laser') as HTMLButtonElement, xray: $('xray') as HTMLButtonElement, litho: $('litho') as HTMLButtonElement, cryo: $('cryo') as HTMLButtonElement, killall: $('killall') as HTMLButtonElement,
  boss: $('boss'), bossName: $('boss-name'), bossBar: $('boss-bar'),
  bonks: $('bonks'), bonkText: $('bonk-text'), bonkBar: $('bonk-bar'),
  over: $('over'), overText: $('over-text'), overRam: $('over-ram'), again: $('again'),
};

const robot = new Robot();
const zombies = new Zombies();
const splats = new Splats();
const beacons = new Beacons();
const traffic = new Traffic(7.2, -7.2);
const weapons = new Weapons(zombies, hit);
const guards = new Guards(guard);
const ionizer = new Ionizer();
/** Shows where a swipe will send the wafer. */
const aimLine = new THREE.Mesh(
  new THREE.PlaneGeometry(0.35, 60).rotateX(-Math.PI / 2).translate(0, 0.05, -33),
  new THREE.MeshBasicMaterial({ color: 0xffc247, transparent: true, opacity: 0.45, depthWrite: false }),
);
aimLine.visible = false;
const root = new THREE.Group();
/** Explosions in progress. */
const effects = new THREE.Group();
root.add(zombies.root, splats.mesh, beacons.root, traffic.root, robot.root, weapons.root, guards.root, ionizer.root, aimLine, effects);

/* ---------- State ---------- */
/** tree: choosing upgrades before a run; ready: before the first wafer is picked, no zombies yet; cleared: between waves. */
type Phase = 'tree' | 'ready' | 'wave' | 'cleared' | 'over';
let phase: Phase = 'tree';
let wave = 1;
let toSpawn = 0, spawnIn = 0;
let boss: Zombie | null = null;
let score = 0, kills = 0;
/** Zombies of this wave: dropped so far, and all of them, with the boss and those it calls in. */
let bonked = 0, horde = 0;
/** RAM earned in this run, in GB. It is banked as it comes in. */
let earned = 0;
let stations: Station[] = [];
let robotBusy = false;
let queued: { station: Station; slot: number } | null = null;
let hovered: Wafer | null = null;
let shake = 0;
/** The weapon being aimed, and where on screen it points: at the nearest zombie until the pointer has been moved. */
let aim: { weapon: 'laser' | 'xray'; at: { x: number; y: number } | null; held: boolean } | null = null;
/** struck: everyone this wafer has already hit. */
type Flight = { wafer: Wafer; v: THREE.Vector3; struck: Set<Zombie> };
let flights: Flight[] = [];
let debris: Debris[] = [];
const MAX_DEBRIS = 5;
const BEST_KEY = 'wafer-games.best-score';
let best = readNumber(BEST_KEY);
/** Whether the run that just ended set the best score. */
let record = false;

function refresh() {
  ui.wave.textContent = String(wave);
  ui.score.textContent = String(score);
  ui.ram.textContent = gb(earned);
  ui.best.textContent = String(Math.max(best, score));
}
function banner(text: string) {
  ui.banner.textContent = text;
  ui.banner.classList.remove('show');
  void ui.banner.offsetWidth; // Restarts the animation.
  ui.banner.classList.add('show');
}
/** Every port stands empty, and nothing is on order. */
const needsOrder = () => !lots.ordered && stations.every((s) => s.state === 'empty');
function hintText() {
  if (phase === 'tree' || phase === 'over') return '';
  if (aim) return aim.weapon === 'laser' ? 'Tap a zombie: the laser takes three' : 'Tap where to fire the X-ray';
  if (hovered) return hovered.label;
  if (!robotBusy && robot.loaded >= 0) {
    const held = robot.arms[robot.loaded].wafer!;
    if (held.kind) return held.label;
    return wave === 1 ? 'Swipe toward a zombie: faster flies farther' : '';
  }
  if (robotBusy) return '';
  if (needsOrder()) return 'Choose the next FOUP';
  if (wave > 1) return '';
  const has = (s: Station['state']) => stations.some((st) => st.state === s);
  if (has('open')) return phase === 'ready' ? 'Tap a wafer. The zombies come once you hold one' : 'Tap a wafer';
  if (has('closed')) return 'Tap the FOUP to open it';
  if (has('load')) return 'Tap the FOUP to load it';
  return '';
}

/** Part of a GB left over from the yield bonus. */
let spare = 0;
/** Returns how much came in with the bonus. */
function earn(base: number) {
  const exact = base * RAM_YIELD[progress.level('yield')] + spare;
  const ram = Math.floor(exact);
  spare = exact - ram;
  earned += ram;
  progress.earn(ram);
  refresh();
  return ram;
}

/* ---------- Game flow ---------- */
function addStation() {
  const s = new Station(stations.length, { supply: () => lots.take(), pace: HOIST_PACE[progress.level('hoist')], auto: progress.level('auto') });
  stations.push(s);
  root.add(s.root, s.rail);
}
/** Clears the floor and sets up the robot with the upgrades bought so far. */
function reset() {
  cancelTweens(); // Abandons every running sequence.
  for (const s of stations) s.dispose();
  for (const f of flights) f.wafer.removeFromParent();
  for (const d of debris) d.dispose();
  stations = [];
  flights = [];
  debris = [];
  effects.clear();
  ui.pops.replaceChildren();
  ui.banner.classList.remove('show');
  zombies.clear();
  splats.clear();
  boss = null;
  setMood(true);
  robot.reset();
  robot.dual = progress.level('arm') > 0;
  robot.pace = SERVO_PACE[progress.level('servo')];
  weapons.reset(progress.level('laser'), progress.level('xray'), progress.level('litho'), progress.level('cryo'), progress.level('killall'));
  guards.reset((id) => progress.level(id) > 0);
  ionizer.reset(progress.level('ionizer') > 0);
  aim = null;
  robotBusy = false;
  queued = hovered = null;
  score = earned = kills = toSpawn = bonked = horde = 0;
  lots.reset();
  wave = 1;
  phase = 'tree';
  ui.over.hidden = true;
  tree.close();
  document.body.classList.remove('lost');
  for (let i = 0; i <= progress.level('port'); i++) addStation();
  refresh();
}
function openTree() {
  reset();
  tree.open();
}
function startRun() {
  reset();
  phase = 'ready';
}
function startWave() {
  phase = 'wave';
  toSpawn = horde = wavePlan(wave).count;
  bonked = 0;
  spawnIn = 0.5;
  guards.arm();
  if (isBossWave(wave)) {
    const plan = bossPlan(wave);
    horde++;
    boss = zombies.spawnBoss(plan.speed, plan.hp);
    ui.bossName.textContent = plan.name;
    banner(`Boss: ${plan.name}`);
    sfx.roar();
  } else banner(`Wave ${wave}`);
  sfx.alarm();
  refresh();
}
function runWave(dt: number) {
  const plan = wavePlan(wave);
  spawnIn -= dt;
  if (toSpawn > 0 && spawnIn <= 0 && zombies.spawn(plan.speed, kindFor(wave))) {
    toSpawn--;
    spawnIn = plan.interval * (0.6 + Math.random() * 0.8);
    if (Math.random() < 0.4) sfx.groan();
  }
  guards.watch(zombies);
  const reached = zombies.walking.find((z) => z.arrived);
  if (reached) gameOver();
  else if (!toSpawn && !zombies.walking.length) void clearWave();
}
async function clearWave() {
  phase = 'cleared';
  const bonus = earn(waveBonus(wave));
  banner(`Wave ${wave} cleared, +${gb(bonus)}`);
  sfx.chime();
  await wait(3);
  wave++;
  startWave();
}
function gameOver() {
  phase = 'over';
  weapons.cease();
  endAim();
  swipe = null;
  aimLine.visible = false;
  shake = 0.6;
  sfx.over();
  document.body.classList.add('lost');
  record = score > best;
  if (record) {
    best = score;
    saveNumber(BEST_KEY, best);
  }
  ui.overText.textContent = `${record ? 'New best score' : 'Score'}: ${score}. You dropped ${kills} ${kills === 1 ? 'zombie' : 'zombies'} and fell in wave ${wave}.`;
  ui.overRam.textContent = `+${gb(earned)} of RAM`;
  refresh();
  void wait(1.8).then(() => { ui.over.hidden = false; });
}

/* ---------- Zombies going down ---------- */
const v3 = new THREE.Vector3();
function hit(z: Zombie, damage: number, cause: Cause, dir?: THREE.Vector2) {
  if (cause === 'litho') sfx.expose();
  z.hp -= damage;
  if (z.hp > 0) {
    z.stagger();
    splats.burst(z.position, z.glow, 5);
    if (z.nextStage()) enrage(z);
    return;
  }
  const { score: factor, ram: base } = KINDS[z.kind];
  const big = z === boss;
  const ram = big ? base * bossPlan(wave).ram : base;
  splats.burst(z.position, z.glow, big ? 90 : 14, big ? 2 : 1);
  if (big) {
    boss = null;
    shake = 1;
    sfx.boom();
    explode(effects, z.position.clone().setY(4), 12);
    banner(`${ui.bossName.textContent} down`);
  }
  const points = Math.round(reward(z.distance) * factor);
  zombies.drop(z, dir ?? new THREE.Vector2(z.position.x, z.position.z), cause);
  kills++;
  bonked++;
  lots.drop();
  sfx.bonk(bonked / horde);
  ui.bonks.animate([{ transform: 'scale(1.22)', filter: 'brightness(1.8)' }, { transform: 'none', filter: 'none' }], { duration: 320, easing: 'cubic-bezier(0.2, 1.6, 0.4, 1)' });
  score += points;
  earn(ram);
  sfx.down();
  v3.copy(z.position).setY(5.4).project(camera);
  const pop = document.createElement('i');
  if (big || !ui.pops.querySelector('b')) { // One shout at a time, or they pile up.
    const words = SHOUTS[cause];
    const shout = document.createElement('b');
    shout.textContent = words[Math.floor(Math.random() * words.length)];
    pop.append(shout);
  }
  pop.append(`+${points}`);
  pop.style.left = `${(v3.x + 1) * 50}%`;
  pop.style.top = `${(1 - v3.y) * 50}%`;
  pop.addEventListener('animationend', () => pop.remove());
  ui.pops.append(pop);
  refresh();
}
const SHOUTS: Record<Cause, string[]> = {
  wafer: ['SPLAT!', 'CRACK!', 'SMASH!', 'BONK!'], blast: ['BOOM!', 'KABOOM!'], laser: ['SIZZLE!', 'TOASTY!'], xray: ['ZAP!', 'BZZT!'], litho: ['EXPOSED!', 'PRINTED!'], guard: ['HALT!', 'NO ENTRY!'], killall: ['KILLED!', 'RUN!'],
};
/** A safety device got one. It only throws a boss back. */
function guard(z: Zombie) {
  sfx.zap();
  shake = 0.3;
  if (z === boss) z.position.z -= BOSS_THROW;
  hit(z, z === boss ? BOSS_HIT.guard : Infinity, 'guard', new THREE.Vector2(0, -1));
}
/** The boss changes hazard and calls in some of the same kind. */
function enrage(z: Zombie) {
  sfx.roar();
  shake = 0.5;
  splats.burst(z.position, z.glow, 40, 1.7);
  const { calls } = bossPlan(wave);
  for (let i = 0; i < calls; i++) {
    const side = i % 2 ? 1 : -1;
    if (zombies.spawn(wavePlan(wave).speed * 0.8, kindFor(wave), new THREE.Vector3(side * (4 + (i >> 1) % 2 * 2.5), 0, z.position.z - 4 - (i >> 1) * 2.5))) horde++;
  }
}
function flash(color: string) {
  ui.flash.style.background = color;
  ui.flash.animate([{ opacity: 0.55 }, { opacity: 0 }], { duration: 450, easing: 'ease-out' });
}
const WEAPONS = ['laser', 'xray', 'litho', 'cryo', 'killall'] as const;
/** The laser and the X-ray are aimed first; asking for the same one again puts it away. The others need no aim. */
function fire(which: (typeof WEAPONS)[number]) {
  if (phase !== 'wave') return;
  if (which === 'litho') {
    if (weapons.fireLitho()) sfx.litho(weapons.litho.burst);
  } else if (which === 'cryo') {
    if (weapons.fireCryo()) {
      sfx.freeze();
      flash('#bfeaff');
    }
  } else if (which === 'killall') {
    if (weapons.fireKillAll()) {
      sfx.killall();
      flash('#3f74d8');
      shake = 0.8;
    }
  } else {
    const again = aim?.weapon === which;
    endAim();
    if (again || !weapons[which].ready) return;
    swipe = null;
    aimLine.visible = false;
    hovered = null;
    canvas.style.cursor = 'crosshair';
    aim = { weapon: which, at: null, held: false };
  }
}
function endAim() {
  if (!aim) return;
  aim = null;
  canvas.style.cursor = 'default';
  weapons.hideAim();
}
/** Pixels between a point on screen and a zombie, from its feet to its head. */
function gapTo(z: Zombie, x: number, y: number) {
  const px = (h: number) => {
    v3.copy(z.position).setY(h).project(camera);
    return { x: (v3.x + 1) * 0.5 * innerWidth, y: (1 - v3.y) * 0.5 * innerHeight };
  };
  const feet = px(0), head = px(5);
  return Math.hypot(feet.x - x, y - THREE.MathUtils.clamp(y, head.y, feet.y));
}
/** What the weapon being aimed would hit right now. The laser takes the zombie closest to the pointer. */
function laserTargets() {
  const at = aim?.at;
  const near = zombies.walking.filter((z) => z.exposed && z.distance < LASER.range)
    .map((z) => ({ z, gap: at ? gapTo(z, at.x, at.y) : z.distance })).sort((a, b) => a.gap - b.gap)[0];
  return near ? weapons.laserTargets(near.z) : [];
}
function xrayYaw() {
  const from = weapons.xray.root.position;
  let p: THREE.Vector3 | null | undefined;
  if (aim?.at) {
    p = groundAt(aim.at.x, aim.at.y);
    if (!p) { // Above the horizon: far off in that direction.
      const { origin, direction } = castFrom(aim.at.x, aim.at.y).ray;
      p = origin.clone().addScaledVector(direction, 200);
    }
  } else p = [...zombies.walking].sort((a, b) => a.distance - b.distance)[0]?.position;
  return p ? THREE.MathUtils.clamp(bearing(from, p), -MAX_YAW, MAX_YAW) : 0;
}
/** Keeps the aim marks on what they mark. */
function takeAim() {
  if (!aim) return;
  if (phase !== 'wave') endAim();
  else if (aim.weapon === 'laser') weapons.showLaser(laserTargets());
  else weapons.showXray(xrayYaw());
}
function shoot() {
  if (!aim || phase !== 'wave') return;
  if (aim.weapon === 'laser') {
    if (!weapons.fireLaser(laserTargets())) { // Nobody there yet: keep aiming.
      aim.held = false;
      return;
    }
    sfx.laser(weapons.laser.burst);
  } else if (weapons.fireXray(xrayYaw())) {
    sfx.xray();
    flash('#9fefff');
  }
  endAim();
}

/* ---------- Robot ---------- */
/** Loads one wafer, the tapped one or the top one. A tap on another FOUP meanwhile is served on the same trip while an arm is free. */
async function pick(station: Station, slot: number) {
  if (robotBusy) {
    queued = { station, slot };
    return;
  }
  if (station.state !== 'open' || robot.free < 0) return;
  robotBusy = true;
  sfx.servo(0.45);
  let next: typeof queued = { station, slot };
  for (let first = true; next; first = false) {
    hovered = null;
    await take(next.station, next.slot, first || next.station !== station ? 0.42 : 0.15);
    station = next.station;
    next = queued?.station.state === 'open' && robot.free >= 0 ? queued : null;
    if (next) queued = null;
  }
  await robot.move({ theta: 0, z: HOME_Z }, 0.4);
  robotBusy = false;
  if (phase === 'ready') startWave();
  runQueue();
}
/** Takes a wafer out of an open FOUP with a free arm, turning there in the given time. */
async function take(station: Station, slot: number, time: number) {
  const { foup } = station;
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
function runQueue() {
  const q = queued;
  queued = null;
  if (q) void pick(q.station, q.slot);
}
/** Nudges the throw onto a zombie that is nearly in line. */
function assist(yaw: number) {
  let off = ASSIST[progress.level('align')];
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
  root.attach(wafer);
  const v = new THREE.Vector3();
  launch(v, power, loft, yaw, FLAT, TOSS_BOOST[progress.level('toss')]);
  flights.push({ wafer, v, struck: new Set() });
  void robot.move({ [reach]: HOME_R }, 0.3);
  robotBusy = false;
  runQueue();
}
function shatter({ wafer, v }: Flight, normal: THREE.Vector3) {
  const pile = new Debris(wafer, v, normal);
  wafer.removeFromParent();
  root.add(pile.group);
  debris.push(pile);
  if (debris.length > MAX_DEBRIS) debris.shift()!.dispose();
  sfx.shatter();
  if (phase === 'over') return;
  const at = wafer.position;
  if (wafer.kind === 'explosive') {
    sfx.boom();
    shake = 0.5;
    const radius = BLAST_R[progress.level('blast')];
    explode(effects, at.clone(), radius);
    for (const { z, dir } of around(at, radius)) hit(z, 3, 'blast', dir);
  }
}
function around(at: THREE.Vector3, radius: number) {
  return zombies.walking
    .map((z) => ({ z, dir: new THREE.Vector2(z.position.x - at.x, z.position.z - at.z) }))
    .filter(({ dir }) => dir.length() < radius);
}
/** Sends a ricochet wafer on to the closest zombie it has not hit yet. Returns false when there is none. */
function bounce(f: Flight) {
  const p = f.wafer.position;
  if (f.struck.size > RICOCHET.bounces) return false;
  const next = around(p, RICOCHET.range).filter(({ z }) => z.exposed && !f.struck.has(z)).sort((a, b) => a.dir.length() - b.dir.length())[0];
  if (!next) return false;
  aimAt(f.v, p, next.z.position, RICOCHET.speed);
  sfx.bounce();
  return true;
}
/** Returns whether the wafer is still in the air. */
function fly(f: Flight, dt: number) {
  const p = f.wafer.position;
  stepFlight(p, f.v, dt);
  f.wafer.rotateY(13 * dt);
  const victim = phase === 'over' ? undefined : zombies.touching(p, f.struck);
  if (victim) {
    const { kind } = f.wafer;
    f.struck.add(victim);
    hit(victim, kind === 'sic' ? 3 : 1, 'wafer', new THREE.Vector2(f.v.x, f.v.z));
    if (kind === 'sic' || (kind === 'ricochet' && bounce(f))) return true;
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
function stationAt(e: PointerEvent) {
  const ray = castFrom(e.clientX, e.clientY);
  const ports = stations.filter((s) => s.state !== 'empty');
  const hit = ray.intersectObjects(ports.map((s) => s.foup.hit), false)[0]?.object;
  return ports.find((s) => s.foup.hit === hit);
}
/** Slot of the wafer under the pointer, or -1. */
function slotAt(e: PointerEvent, { foup }: Station) {
  const hit = castFrom(e.clientX, e.clientY).intersectObjects(foup.slots.filter((s) => s.wafer).map((s) => s.hit), false)[0]?.object;
  return foup.slots.findIndex((s) => s.hit === hit);
}
function tap(station: Station, slot: number) {
  if (station.state === 'load') void station.load();
  else if (station.state === 'closed') void station.open();
  else if (station.state === 'open') void pick(station, slot);
}
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -HOME_Z);
function groundAt(x: number, y: number) {
  return castFrom(x, y).ray.intersectPlane(plane, new THREE.Vector3());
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

let swipe: Sample[] | null = null;

function down(e: PointerEvent) {
  if (aim) {
    aim.at = { x: e.clientX, y: e.clientY };
    aim.held = true;
    return;
  }
  swipe = [sampleOf(e)];
}
function move(e: PointerEvent) {
  if (aim) {
    if (aim.held || e.pointerType === 'mouse') aim.at = { x: e.clientX, y: e.clientY };
    return;
  }
  if (swipe) {
    swipe.push(sampleOf(e));
    const dx = e.clientX - swipe[0].x, dy = e.clientY - swipe[0].y;
    aimLine.visible = phase !== 'over' && robot.loaded >= 0 && dy < -TAP_PX;
    if (aimLine.visible) aimLine.rotation.y = -headingOf(dx, dy);
    return;
  }
  if (e.pointerType !== 'mouse' || phase === 'over' || phase === 'tree') return;
  const s = stationAt(e);
  hovered = s?.state === 'open' ? s.foup.slots[slotAt(e, s)]?.wafer ?? null : null;
  canvas.style.cursor = s && s.state !== 'busy' ? 'pointer' : robot.loaded >= 0 ? 'grab' : 'default';
}
function cancel() {
  endAim();
  swipe = null;
  aimLine.visible = false;
}
function up(e: PointerEvent) {
  if (aim?.held) {
    aim.at = { x: e.clientX, y: e.clientY };
    shoot();
    return;
  }
  if (!swipe) return;
  const path = swipe;
  swipe = null;
  aimLine.visible = false;
  if (phase === 'over' || phase === 'tree') return;
  const { dx, dy, speed } = readSwipe(path, sampleOf(e));
  if (Math.hypot(dx, dy) < TAP_PX) {
    const s = stationAt(e);
    if (s) tap(s, slotAt(e, s));
    return;
  }
  if (dy > -TAP_PX) return;
  void toss(powerOf(speed), THREE.MathUtils.clamp(Math.hypot(dx, dy) / innerHeight / 0.7, 0, 1), headingOf(dx, dy));
}
for (const which of WEAPONS) {
  ui[which].addEventListener('click', () => {
    fire(which);
    ui[which].blur();
  });
}
$('run').addEventListener('click', startRun);
ui.again.addEventListener('click', openTree);
$('over-share').addEventListener('click', () => void shareResult({
  mode: 'Zombie attack', label: 'Final score', value: String(score), record, color: '#ffc247',
  stats: [['High score', String(best)], ['Reached wave', String(wave)], ['Zombies bonked', String(kills)]],
  eye: new THREE.Vector3(0, 4.2, 5.5), look: new THREE.Vector3(0, 1.5, -9),
}, `I scored ${score} and reached wave ${wave} of the zombie attack in Wafer Games. Can you beat that?`));

/** The next sensible step: toss at the nearest zombie, or move a FOUP along. */
function autoStep() {
  if (aim) {
    shoot();
    return;
  }
  if (robot.loaded >= 0) {
    if (robotBusy) return;
    const z = zombies.walking.filter((o) => o.exposed).sort((a, b) => a.distance - b.distance)[0];
    if (z) void toss(THREE.MathUtils.clamp(z.distance / 80, 0.15, 1), 0.5, Math.atan2(z.position.x, -z.position.z));
    return;
  }
  for (const state of ['open', 'closed', 'load'] as const) {
    const s = stations.find((o) => o.state === state);
    if (!s) continue;
    tap(s, -1);
    if (state === 'open' && robot.dual) queued = { station: s, slot: -1 }; // One for the reserve.
    return;
  }
  if (!lots.ordered && stations.some((s) => s.state === 'empty')) lots.orderAny();
}
function key(k: string) {
  if (phase === 'over' || phase === 'tree') return;
  if (k === '1') fire('laser');
  else if (k === '2') fire('xray');
  else if (k === '3') fire('litho');
  else if (k === '4') fire('cryo');
  else if (k === '5') fire('killall');
  else if (k === ' ' || k === 'Enter') autoStep();
}

/* ---------- Loop ---------- */
const eye = new THREE.Vector3(), look = new THREE.Vector3();
function resize(portrait: boolean) {
  // Behind the robot and just under the hoist rails; far enough back to keep the side ports in view.
  eye.set(0, 7.3, portrait ? 18 : 12.5);
  look.set(0, portrait ? 3.4 : 2.6, -9);
}

function update(dt: number) {
  updateTweens(dt);
  if (phase === 'wave') runWave(dt);
  zombies.update(dt);
  if (ionizer.update(dt, zombies)) sfx.ion();
  takeAim();
  splats.update(dt);
  beacons.update(dt, phase === 'over' || boss ? 2 : phase === 'wave' ? 1 : 0);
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
  camera.position.copy(eye);
  if (shake > 0) camera.position.add(v3.randomDirection().multiplyScalar(shake * 0.5));
  camera.lookAt(look);
  aimSun(0, -16);
  drawHud();
}
function drawHud() {
  const hint = hintText();
  if (ui.hint.textContent !== hint) ui.hint.textContent = hint;
  ui.swipe.hidden = !(wave === 1 && phase === 'wave' && !kills && !robotBusy && robot.loaded >= 0 && !swipe);
  ui.bonks.hidden = !horde || phase === 'over';
  if (!ui.bonks.hidden) {
    const text = `${bonked}/${horde} bonked`;
    if (ui.bonkText.textContent !== text) ui.bonkText.textContent = text;
    ui.bonkBar.style.transform = `scaleX(${bonked / horde})`;
    ui.bonks.classList.toggle('done', bonked >= horde);
  }
  lots.draw(phase !== 'tree' && phase !== 'over', stations.some((s) => s.state === 'empty'));
  ui.boss.hidden = !boss || phase !== 'wave';
  if (boss) ui.bossBar.style.transform = `scaleX(${boss.hp / boss.most})`;
  for (const which of WEAPONS) {
    const t = weapons[which], b = ui[which];
    b.hidden = !t.level || phase === 'over' || phase === 'tree';
    b.disabled = !t.ready;
    b.setAttribute('aria-pressed', String(aim?.weapon === which));
    b.style.setProperty('--charge', String(1 - t.cool / t.reload));
  }
}

export const defense: Mode = { root, hud: $('hud-defense'), start: openTree, stop: reset, update, resize, down, move, up, cancel, key };

// Lets a script play faster than real time, to check the balance and take screenshots.
if (import.meta.env.DEV) {
  Object.assign(window, {
    game: {
      update, camera, eye, look, autoStep, toss, fire, startRun, openTree, startWave, lots, robot, weapons, guards, zombies, progress, tree,
      get boss() { return boss; },
      get stations() { return stations; },
      get state() { return { phase, wave, score, earned, kills, bonked, horde, toSpawn, walking: zombies.walking.length }; },
      set wave(n: number) { wave = n; refresh(); },
    },
  });
}
