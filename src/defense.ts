import * as THREE from 'three';
import { frame, groundAt, headingOf, makeAimLine } from './aim';
import { Beacons } from './alarm';
import { sfx } from './audio';
import { ASSIST, BLAST_R, bossPlan, CHILL, isBossWave, kindFor, KINDS, RAM_YIELD, reward, RICOCHET, waveBonus, wavePlan } from './balance';
import { Cell } from './cell';
import { HALF_WIDTH } from './fab';
import { aimAt, FLAT, stepFlight } from './flight';
import { Traffic } from './oht';
import { lots } from './lots';
import { gb, progress } from './progress';
import { $, aimSun, camera, canvas, type Mode, popUp, powerOf, readNumber, readSwipe, type Sample, sampleOf, saveNumber, setMood, shared, TAP_PX } from './stage';
import { shareButtons } from './share';
import { Splats } from './splat';
import { cancelTweens, updateTweens, wait } from './tween';
import { tree } from './tree';
import { Debris, type Wafer, WAFER_R } from './wafer';
import { COLD, explode, FIRE, Weapons } from './weapons';
import { type Cause, turn, type Zombie, Zombies } from './zombies';

const ui = {
  wave: $('wave'), score: $('score'), ram: $('ram'), best: $('best'), ...shared,
  banner: $('banner'), pops: $('pops'), flash: $('flash'),
  laser: $('laser') as HTMLButtonElement, xray: $('xray') as HTMLButtonElement, litho: $('litho') as HTMLButtonElement,
  boss: $('boss'), bossName: $('boss-name'), bossBar: $('boss-bar'),
  bonks: $('bonks'), bonkText: $('bonk-text'), bonkBar: $('bonk-bar'),
  over: $('over'), overText: $('over-text'), overRam: $('over-ram'), again: $('again'),
};

const zombies = new Zombies();
const splats = new Splats();
const beacons = new Beacons();
const traffic = new Traffic(7.2, -7.2);
const weapons = new Weapons(zombies, hit);
const aimLine = makeAimLine();
const root = new THREE.Group();
const cell = new Cell(root, {
  supply: () => lots.take(),
  onHeld: () => { if (phase === 'ready') startWave(); },
  onThrown: (wafer, v) => flights.push({ wafer, v, struck: new Set() }),
});
const { robot } = cell;
/** Explosions in progress. */
const effects = new THREE.Group();
root.add(zombies.root, splats.mesh, beacons.root, traffic.root, weapons.root, aimLine, effects);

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
let shake = 0;
/** struck: everyone this wafer has already hit. */
type Flight = { wafer: Wafer; v: THREE.Vector3; struck: Set<Zombie> };
let flights: Flight[] = [];
let debris: Debris[] = [];
const MAX_DEBRIS = 5;
const BEST_KEY = 'wafer-games.best-score';
let best = readNumber(BEST_KEY);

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
const needsOrder = () => !lots.ordered && cell.stations.every((s) => s.state === 'empty');
function hintText() {
  if (phase === 'tree' || phase === 'over') return '';
  if (cell.hovered) return cell.hovered.label;
  if (cell.ready) {
    const held = robot.arms[robot.loaded].wafer!;
    if (held.kind) return held.label;
    return wave === 1 ? 'Swipe toward a zombie: faster flies farther' : '';
  }
  if (cell.busy) return '';
  if (needsOrder()) return 'Choose the next FOUP';
  if (wave > 1) return '';
  if (cell.has('open')) return phase === 'ready' ? 'Tap a wafer. The zombies come once you hold one' : 'Tap a wafer';
  if (cell.has('closed')) return 'Tap the FOUP to open it';
  if (cell.has('load')) return 'Tap the FOUP to load it';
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
/** Clears the floor and sets up the robot with the upgrades bought so far. */
function reset() {
  cancelTweens(); // Abandons every running sequence.
  for (const f of flights) f.wafer.removeFromParent();
  for (const d of debris) d.dispose();
  flights = [];
  debris = [];
  effects.clear();
  ui.pops.replaceChildren();
  ui.banner.classList.remove('show');
  zombies.clear();
  splats.clear();
  boss = null;
  setMood(true);
  weapons.reset(progress.level('laser'), progress.level('xray'), progress.level('litho'));
  score = earned = kills = toSpawn = bonked = horde = 0;
  lots.reset();
  wave = 1;
  phase = 'tree';
  ui.over.hidden = true;
  tree.close();
  document.body.classList.remove('lost');
  cell.reset(); // After the lots, which the ports order from.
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
  swipe = null;
  aimLine.visible = false;
  shake = 0.6;
  sfx.over();
  document.body.classList.add('lost');
  const record = score > best;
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
    explode(effects, z.position.clone().setY(4), 12, FIRE);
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
  // One shout at a time, or they pile up.
  const words = SHOUTS[cause];
  const shout = big || !ui.pops.querySelector('b') ? words[Math.floor(Math.random() * words.length)] : '';
  popUp(ui.pops, v3.copy(z.position).setY(5.4), `+${points}`, shout);
  refresh();
}
const SHOUTS: Record<Cause, string[]> = {
  wafer: ['SPLAT!', 'CRACK!', 'SMASH!', 'BONK!'], blast: ['BOOM!', 'KABOOM!'], laser: ['SIZZLE!', 'TOASTY!'], xray: ['ZAP!', 'BZZT!'], litho: ['EXPOSED!', 'PRINTED!'],
};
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
const WEAPONS = ['laser', 'xray', 'litho'] as const;
function fire(which: (typeof WEAPONS)[number]) {
  if (phase !== 'wave') return;
  if (which === 'laser') {
    if (weapons.fireLaser()) sfx.laser(weapons.laser.burst);
  } else if (which === 'litho') {
    if (weapons.fireLitho()) sfx.litho(weapons.litho.burst);
  } else if (weapons.fireXray()) {
    sfx.xray();
    flash('#9fefff');
  }
}

/* ---------- Robot ---------- */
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
  if (cell.ready) await cell.toss(power, loft, assist(aim), FLAT);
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
    explode(effects, at.clone(), radius, FIRE);
    for (const { z, dir } of around(at, radius)) hit(z, 3, 'blast', dir);
  } else if (wafer.kind === 'cryo') {
    sfx.freeze();
    explode(effects, at.clone(), CHILL.radius, COLD);
    for (const { z } of around(at, CHILL.radius)) if (z.kind !== 'frozen') z.chill = CHILL.time[progress.level('cryo')] ?? 0;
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
let swipe: Sample[] | null = null;

function down(e: PointerEvent) {
  swipe = [sampleOf(e)];
  if (weapons.laser.burst > 0) weapons.steer = groundAt(e.clientX, e.clientY);
}
function move(e: PointerEvent) {
  if (swipe) {
    swipe.push(sampleOf(e));
    if (weapons.laser.burst > 0) weapons.steer = groundAt(e.clientX, e.clientY);
    const dx = e.clientX - swipe[0].x, dy = e.clientY - swipe[0].y;
    aimLine.visible = phase !== 'over' && robot.loaded >= 0 && dy < -TAP_PX;
    if (aimLine.visible) aimLine.rotation.y = -headingOf(dx, dy);
    return;
  }
  if (e.pointerType !== 'mouse' || phase === 'over' || phase === 'tree') return;
  canvas.style.cursor = cell.hover(e) ? 'pointer' : robot.loaded >= 0 ? 'grab' : 'default';
}
function cancel() {
  swipe = null;
  aimLine.visible = false;
}
function up(e: PointerEvent) {
  if (!swipe) return;
  const path = swipe;
  swipe = null;
  aimLine.visible = false;
  if (phase === 'over' || phase === 'tree') return;
  const { dx, dy, speed } = readSwipe(path, sampleOf(e));
  if (Math.hypot(dx, dy) < TAP_PX) {
    cell.tapAt(e);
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
shareButtons($('over-share'), () => `I scored ${score} and reached wave ${wave} of the zombie attack in Wafer Games. Can you beat that?`);

/** The next sensible step: toss at the nearest zombie, or move a FOUP along. */
function autoStep() {
  if (robot.loaded >= 0) {
    if (cell.busy) return;
    const z = zombies.walking.filter((o) => o.exposed).sort((a, b) => a.distance - b.distance)[0];
    if (z) void toss(THREE.MathUtils.clamp(z.distance / 80, 0.15, 1), 0.5, Math.atan2(z.position.x, -z.position.z));
    return;
  }
  if (cell.step()) return;
  if (!lots.ordered && cell.has('empty')) lots.orderAny();
}
function key(k: string) {
  if (phase === 'over' || phase === 'tree') return;
  if (k === '1') fire('laser');
  else if (k === '2') fire('xray');
  else if (k === '3') fire('litho');
  else if (k === ' ' || k === 'Enter') autoStep();
}

/* ---------- Loop ---------- */
const eye = new THREE.Vector3(), look = new THREE.Vector3();
const resize = (portrait: boolean) => frame(eye, look, portrait);

function update(dt: number) {
  updateTweens(dt);
  if (phase === 'wave') runWave(dt);
  zombies.update(dt);
  splats.update(dt);
  beacons.update(dt, phase === 'over' || boss ? 2 : phase === 'wave' ? 1 : 0);
  weapons.update(dt);
  for (let i = 0; i < 4; i++) flights = flights.filter((f) => fly(f, dt / 4));
  for (const d of debris) d.update(dt);
  cell.update(dt);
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
  ui.swipe.hidden = !(wave === 1 && phase === 'wave' && !kills && cell.ready && !swipe);
  ui.bonks.hidden = !horde || phase === 'over';
  if (!ui.bonks.hidden) {
    const text = `${bonked}/${horde} bonked`;
    if (ui.bonkText.textContent !== text) ui.bonkText.textContent = text;
    ui.bonkBar.style.transform = `scaleX(${bonked / horde})`;
    ui.bonks.classList.toggle('done', bonked >= horde);
  }
  lots.draw(phase !== 'tree' && phase !== 'over', cell.has('empty'));
  ui.boss.hidden = !boss || phase !== 'wave';
  if (boss) ui.bossBar.style.transform = `scaleX(${boss.hp / boss.most})`;
  for (const which of WEAPONS) {
    const t = weapons[which], b = ui[which];
    b.hidden = !t.level || phase === 'over' || phase === 'tree';
    b.disabled = !t.ready;
    b.style.setProperty('--charge', String(1 - t.cool / t.reload));
  }
}

export const defense: Mode = { root, hud: $('hud-defense'), start: openTree, stop: reset, update, resize, down, move, up, cancel, key };

// Lets a script play faster than real time, to check the balance and take screenshots.
if (import.meta.env.DEV) {
  Object.assign(window, {
    game: {
      update, camera, eye, look, autoStep, toss, fire, startRun, openTree, startWave, lots, robot, weapons, zombies, progress, tree,
      get boss() { return boss; },
      get stations() { return cell.stations; },
      get state() { return { phase, wave, score, earned, kills, bonked, horde, toSpawn, walking: zombies.walking.length }; },
      set wave(n: number) { wave = n; refresh(); },
    },
  });
}
