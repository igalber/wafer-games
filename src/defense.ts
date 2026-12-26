import * as THREE from 'three';
import { AT, award, checkProgress, countBonk } from './achievements';
import { headingOf, makeAimLine, makeCurve, Rig } from './aim';
import { Beacons } from './alarm';
import { sfx } from './audio';
import { BOSS_HIT, BOSS_RAM, BOSS_THROW, bossPlan, canSneak, GENTLE, type GuardId, HEADSHOT, isBossWave, kindFor, KINDS, LASER, PAUSE, RAM_YIELD, reward, sneakPlan, SPREAD, wavePlan, waveRam, type Way, type ZombieKind } from './balance';
import { begin as beginForBoard, record as recordForBoard, reportResult } from './board';
import { Cell } from './cell';
import { count, track } from './diagnostics';
import { UNITS_PER_M } from './fab';
import { bendOf } from './flight';
import { Guards, Ionizer } from './guards';
import { Traffic } from './oht';
import { lots } from './lots';
import { gb, progress } from './progress';
import { scores } from './scores';
import { $ } from './dom';
import { aimSun, camera, canvas, isPortrait, type Mode, popUp, powerOf, readSwipe, type Sample, sampleOf, setMood, shared, TAP_PX } from './stage';
import { readNumber, SAVED, saveNumber } from './storage';
import { shareResult } from './share';
import { Splats } from './splat';
import { Strollers } from './stroll';
import { cancelTweens, updateTweens, wait } from './tween';
import { tree } from './tree';
import type { Wafer } from './wafer';
import { explode, Weapons } from './weapons';
import { makeTosses, REACH, reachOf } from './toss';
import { makeTrigger, WEAPONS } from './trigger';
import { type Cause, type Zombie, Zombies } from './zombies';

const ui = {
  wave: $('wave'), score: $('score'), ram: $('ram'), best: $('best'), ...shared,
  banner: $('banner'), pops: $('pops'),
  boss: $('boss'), bossName: $('boss-name'), bossBar: $('boss-bar'),
  bonks: $('bonks'), bonkText: $('bonk-text'), bonkBar: $('bonk-bar'),
  over: $('over'), overText: $('over-text'), overRam: $('over-ram'), overBoard: $('over-board'), again: $('again'),
};

const zombies = new Zombies();
/** Zombies behind the menu, before a game is started; `main.ts` runs them. */
export const strollers = new Strollers(zombies);
const splats = new Splats();
const beacons = new Beacons();
const traffic = new Traffic(7.2, -7.2);
const weapons = new Weapons(zombies, hit);
const guards = new Guards(guard);
const ionizer = new Ionizer();
const aimLine = makeAimLine(), curve = makeCurve();
const root = new THREE.Group();
const cell = new Cell(root, {
  supply: () => lots.take(),
  onHeld: () => { if (phase === 'ready') startWave(); },
  onThrown: (wafer, v) => tosses.thrown(wafer, v, phase === 'wave'),
});
const { robot } = cell;
/** Explosions in progress. */
const effects = new THREE.Group();
root.add(zombies.root, splats.mesh, beacons.root, traffic.root, weapons.root, guards.root, ionizer.root, aimLine, curve.line, effects);
const jolt = (strength: number) => { shake = strength; };
const tosses = makeTosses({ root, effects, cell, zombies, weapons, hit, jolt, over: () => phase === 'over' });
const trigger = makeTrigger({
  weapons, zombies, begin, used, banner, jolt,
  live: () => phase === 'wave',
  onAim() {
    swipe = null;
    aimLine.visible = curve.line.visible = false;
    cell.hovered = null;
  },
});

/* ---------- State ---------- */
/** tree: choosing upgrades before a run; ready: before the first wafer is picked, no zombies yet; cleared: between waves. */
type Phase = 'tree' | 'ready' | 'wave' | 'cleared' | 'over';
let phase: Phase = 'tree';
let wave = 1;
let toSpawn = 0, spawnIn = 0;
/** Seconds until the next one may come in behind the ionizer, and the ways that were used in this run. */
let sneakIn = 0;
const breached = new Set<Way>();
let boss: Zombie | null = null;
let score = 0, kills = 0;
/** Zombies of this wave: dropped so far, and all of them, with the boss and those it calls in. */
let bonked = 0, horde = 0;
/** RAM earned in this run and in this wave, in GB. It is banked as it comes in. */
let earned = 0, gained = 0;
/** Zombies of this wave that still bring RAM, and how much each does; see `waveRam`. */
let paying = 0, worth = 0;
/** Whether this run has the easier first waves. */
let gentle = false;
/** Seconds this run has lasted. */
let lasted = 0;
let shake = 0;
const BEST_KEY = SAVED.score.name;
let best = readNumber(BEST_KEY);
/** Whether the run that just ended set the best score. */
let record = false;

/* What the achievements need to know about the current wave. */
/** Whether anything but wafers was used: a weapon fired, or a safety device that struck the boss. */
let helped = false;
const tripped = new Set<GuardId>();
/** Whom each weapon has dropped since it was last fired. */
const volley: Partial<Record<Cause, ZombieKind[]>> = {};
/** Seconds each wafer has been on the robot. */
const heldFor = new Map<Wafer, number>();
function newWave() {
  tosses.newWave(wave);
  helped = false;
  tripped.clear();
  heldFor.clear();
}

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
ui.banner.addEventListener('animationend', () => ui.banner.classList.remove('show')); // Or it would play again whenever the HUD comes back after a pause.
/** Every port stands empty, and nothing is on order. */
const needsOrder = () => !lots.ordered && cell.stations.every((s) => s.state === 'empty');
function hintText() {
  if (phase === 'tree' || phase === 'over') return '';
  if (trigger.aiming) return trigger.aiming === 'laser' ? 'Tap a zombie: the laser takes three' : 'Tap where to fire the X-ray';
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
  gained += ram;
  progress.earn(ram);
  checkProgress();
  refresh();
  return ram;
}

/* ---------- Game flow ---------- */
/** Clears the floor and sets up the robot with the upgrades bought so far. */
function reset() {
  cancelTweens(); // Abandons every running sequence.
  progress.renew();
  tosses.clear();
  effects.clear();
  ui.pops.replaceChildren();
  ui.banner.classList.remove('show');
  strollers.clear();
  zombies.clear();
  splats.clear();
  boss = null;
  setMood(true);
  weapons.reset(progress.level, progress.stock);
  guards.reset((id) => progress.level(id) > 0);
  ionizer.reset(progress.level('ionizer') > 0);
  trigger.clear();
  best = readNumber(BEST_KEY);
  spare = 0;
  gentle = scores.deepest <= GENTLE.until;
  score = earned = gained = kills = lasted = toSpawn = bonked = horde = 0;
  breached.clear();
  lots.reset();
  wave = progress.firstWave;
  phase = 'tree';
  ui.over.hidden = true;
  tree.close();
  document.body.classList.remove('lost');
  cell.reset(); // After the lots, which the ports order from.
  resize(isPortrait()); // For the ports and buttons bought since.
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
/** Until the first RAM is earned there is nothing to buy, so a new player goes straight into a run. */
function enter() {
  if (progress.lifetime || progress.unlocked) openTree();
  else startRun();
}
function startWave() {
  phase = 'wave';
  beginForBoard('defense', wave === 1);
  toSpawn = horde = paying = wavePlan(wave, gentle).count;
  worth = waveRam(wave) / paying;
  gained = 0;
  weapons.nextWave();
  bonked = 0;
  spawnIn = 0.5;
  sneakIn = sneakPlan(wave).gap;
  newWave();
  if (wave >= AT.legacyWave && progress.count <= 1) award('legacy');
  guards.arm();
  if (isBossWave(wave)) {
    const plan = bossPlan(wave);
    horde++;
    boss = zombies.spawnBoss(plan.speed, plan.hp, plan.look);
    ui.bossName.textContent = plan.name;
    banner(`Boss: ${plan.name}`);
    sfx.roar();
  } else banner(`Wave ${wave}`);
  sfx.alarm();
  refresh();
}
/** Brings one in through the floor or the ceiling. Returns false when the floor is full. */
function sneak(speed: number, ways: Way[]) {
  const way = ways[Math.floor(Math.random() * ways.length)], kind = kindFor(wave);
  if (!zombies.spawn(speed, canSneak(kind) ? kind : 'walker', undefined, way)) return false;
  sfx.hatch();
  if (!breached.has(way)) banner(way === 'floor' ? 'Floor breach!' : 'Ceiling breach!');
  breached.add(way);
  return true;
}
function runWave(dt: number) {
  const plan = wavePlan(wave, gentle), { ways, gap } = sneakPlan(wave);
  spawnIn -= dt;
  sneakIn -= dt;
  const sneaks = ways.length > 0 && sneakIn <= 0;
  if (toSpawn > 0 && spawnIn <= 0 && (sneaks ? sneak(plan.speed, ways) : zombies.spawn(plan.speed, kindFor(wave)))) {
    if (sneaks) sneakIn = gap * (SPREAD[0] + Math.random() * (SPREAD[1] - SPREAD[0]));
    toSpawn--;
    spawnIn = plan.interval * (SPREAD[0] + Math.random() * (SPREAD[1] - SPREAD[0]));
    if (Math.random() < 0.4) sfx.groan();
  }
  guards.watch(zombies);
  const reached = zombies.walking.find((z) => z.arrived);
  if (reached && progress.immortal) hit(reached, reached.hp, 'guard'); // It breaks on the robot.
  else if (reached) gameOver();
  else if (!toSpawn && !zombies.walking.length) void clearWave();
}
async function clearWave() {
  phase = 'cleared';
  if (tripped.size === guards.all.length) award('interlock');
  tosses.cleared();
  banner(`Wave ${wave} cleared, +${gb(gained)}`);
  sfx.chime();
  await wait(PAUSE);
  wave++;
  startWave();
}
/** Times the wafers on the robot. */
function clockHeld(dt: number) {
  for (const { wafer } of robot.arms) {
    if (!wafer) continue;
    const t = (heldFor.get(wafer) ?? 0) + dt;
    heldFor.set(wafer, t);
    if (t >= AT.queueTime) award('queue-time');
  }
}
function gameOver() {
  phase = 'over';
  if (wave === 1) award('scrapped');
  weapons.cease();
  trigger.endAim();
  swipe = null;
  aimLine.visible = curve.line.visible = false;
  shake = 0.6;
  sfx.over();
  document.body.classList.add('lost');
  best = readNumber(BEST_KEY); // Another tab may have set a better one meanwhile.
  record = score > best && !progress.cheating;
  scores.addRun({ score, wave, kills, ram: earned, upgrades: progress.count });
  if (record) {
    best = score;
    saveNumber(BEST_KEY, best);
  }
  recordForBoard('defense', [score, wave, kills]);
  void reportResult('defense', ui.overBoard);
  ui.overText.textContent = `${record ? 'New best score' : 'Score'}: ${score}. You dropped ${kills} ${kills === 1 ? 'zombie' : 'zombies'} and fell in wave ${wave}.`;
  ui.overRam.textContent = progress.cheating ? 'Cheating, so nothing was saved' : `+${gb(earned)} of RAM`;
  if (!progress.cheating) track('run', { wave, score, kills, seconds: Math.round(lasted), upgrades: progress.count }, 'defense');
  refresh();
  void wait(1.8).then(() => { ui.over.hidden = false; });
}

/* ---------- Zombies going down ---------- */
const v3 = new THREE.Vector3();
/** Returns whether it went down. */
function hit(z: Zombie, damage: number, cause: Cause, dir?: THREE.Vector2) {
  if (cause === 'litho') sfx.expose();
  z.hp -= damage;
  if (z.hp > 0) {
    z.stagger();
    splats.burst(z.position, z.glow, 5);
    if (z.nextStage()) enrage(z);
    return false;
  }
  const { score: factor } = KINDS[z.kind];
  const big = z === boss, head = cause === 'headshot';
  // Those whom a boss has called in come on top of the wave, and bring nothing.
  const ram = big ? BOSS_RAM : paying > 0 ? worth : 0;
  if (!big) paying--;
  splats.burst(z.position, z.glow, big ? 90 : 14, big ? 2 : 1);
  if (big) {
    boss = null;
    shake = 1;
    sfx.boom();
    explode(effects, z.position.clone().setY(4), 12);
    banner(`${ui.bossName.textContent} down`);
  }
  const points = Math.round(reward(z.distance) * factor * (head ? HEADSHOT : 1));
  zombies.drop(z, dir ?? new THREE.Vector2(z.position.x, z.position.z), cause);
  kills++;
  bonked++;
  countBonk();
  count('bonked');
  praise(z, cause, big);
  sfx.bonk(bonked / horde);
  ui.bonks.animate([{ transform: 'scale(1.22)', filter: 'brightness(1.8)' }, { transform: 'none', filter: 'none' }], { duration: 320, easing: 'cubic-bezier(0.2, 1.6, 0.4, 1)' });
  score += points;
  earn(ram);
  if (head) sfx.headshot();
  else sfx.down();
  // One shout at a time, or they pile up.
  const words = SHOUTS[cause];
  const shout = big || head || !ui.pops.querySelector('b') ? words[Math.floor(Math.random() * words.length)] : '';
  popUp(ui.pops, v3.copy(z.position).setY(5.4), `+${points}`, shout).classList.toggle('headshot', head);
  refresh();
  return true;
}
/** Achievements for dropping this zombie. */
function praise(z: Zombie, cause: Cause, big: boolean) {
  if (big) {
    const { name } = bossPlan(wave);
    if (name === 'Shift Manager') award('manager');
    if (name === 'The Auditor') award('auditor');
    if (!helped) award('wafers-only');
  }
  if (cause === 'headshot' && !tosses.guided) award('headshot');
  if ((cause === 'wafer' || cause === 'headshot' || cause === 'blast') && z.distance <= AT.edgeMetres * UNITS_PER_M) award('edge');
  const all = (volley[cause] ??= []);
  all.push(z.kind);
  if (cause === 'laser' && all.filter((k) => k === 'plasma').length >= LASER.targets) award('plasma');
  if (cause === 'xray' && all.length >= AT.xray) award('xray');
  if (cause === 'litho' && all.length >= AT.litho) award('litho');
  if (cause === 'killall' && all.length >= AT.killAll) award('kill-all');
}
/** A weapon is about to fire. */
function begin(weapon: (typeof WEAPONS)[number]) {
  if (!weapons[weapon].ready) return;
  helped = true;
  if (weapon !== 'cryo' && weapon !== 'emo' && weapon !== 'lock') volley[weapon] = [];
}
/** A weapon has fired. With the cheat everyone has them all, which would say nothing about the game. */
function used(weapon: (typeof WEAPONS)[number]) {
  if (!progress.cheating) count(weapon);
  if (weapon !== 'killall') return;
  const all = volley.killall!;
  if (all.length === 1 && all[0] !== 'boss') award('fly');
}
const SHOUTS: Record<Cause, string[]> = {
  wafer: ['SPLAT!', 'CRACK!', 'SMASH!', 'BONK!'], headshot: ['HEADSHOT!'], blast: ['BOOM!', 'KABOOM!'], laser: ['SIZZLE!', 'TOASTY!'], xray: ['ZAP!', 'BZZT!'], litho: ['EXPOSED!', 'PRINTED!'], guard: ['HALT!', 'NO ENTRY!'], killall: ['KILLED!', 'RUN!'],
};
/** A safety device got one. It only throws a boss back. */
function guard(z: Zombie, id: GuardId) {
  tripped.add(id);
  if (z === boss) helped = true;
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
  const { calls } = bossPlan(wave), { ways } = sneakPlan(wave), speed = wavePlan(wave).speed * 0.8;
  for (let i = 0; i < calls; i++) {
    const side = i % 2 ? 1 : -1;
    if (ways.length && i % 3 === 0) {
      if (sneak(speed, [ways[(i / 3) % ways.length]])) horde++; // Every way in turn.
    } else if (zombies.spawn(speed, kindFor(wave), new THREE.Vector3(side * (4 + (i >> 1) % 2 * 2.5), 0, z.position.z - 4 - (i >> 1) * 2.5))) horde++;
  }
}

/* ---------- Input ---------- */
let swipe: Sample[] | null = null;

function down(e: PointerEvent) {
  if (trigger.down(e)) return;
  swipe = [sampleOf(e)];
}
function move(e: PointerEvent) {
  if (trigger.move(e)) return;
  if (swipe) {
    swipe.push(sampleOf(e));
    const dx = e.clientX - swipe[0].x, dy = e.clientY - swipe[0].y;
    aimLine.visible = curve.line.visible = false;
    if (phase === 'over' || robot.loaded < 0 || dy >= -TAP_PX) return;
    const yaw = headingOf(dx, dy), reach = reachOf(e.clientX, e.clientY);
    const bend = tosses.bendTo(swipe, yaw, reach);
    const line = bend ? curve.line : aimLine;
    if (bend) curve.set(bend, reach);
    line.visible = true;
    line.rotation.y = -yaw;
    return;
  }
  if (e.pointerType !== 'mouse' || phase === 'over' || phase === 'tree') return;
  canvas.style.cursor = cell.hover(e) ? 'pointer' : robot.loaded >= 0 ? 'grab' : 'default';
}
/** The FOUPs have letters and the weapons numbers, in the order of `WEAPONS`. */
function key(code: string) {
  lots.key(code);
  trigger.key(code);
}
function cancel() {
  trigger.endAim();
  swipe = null;
  aimLine.visible = curve.line.visible = false;
}
function up(e: PointerEvent) {
  if (trigger.up(e)) return;
  if (!swipe) return;
  const path = swipe;
  swipe = null;
  aimLine.visible = curve.line.visible = false;
  if (phase === 'over' || phase === 'tree') return;
  const { dx, dy, speed } = readSwipe(path, sampleOf(e));
  if (Math.hypot(dx, dy) < TAP_PX) {
    cell.tapAt(e);
    return;
  }
  if (dy > -TAP_PX) return;
  void tosses.toss(powerOf(speed), THREE.MathUtils.clamp(Math.hypot(dx, dy) / innerHeight / 0.7, 0, 1), headingOf(dx, dy), bendOf([...path, sampleOf(e)]), reachOf(e.clientX, e.clientY));
}
$('run').addEventListener('click', startRun);
ui.again.addEventListener('click', openTree);
$('over-share').addEventListener('click', () => void shareResult({
  mode: 'Zombie attack', label: 'Final score', value: String(score), record, color: '#ffc247',
  stats: [['High score', String(best)], ['Reached wave', String(wave)], ['Zombies bonked', String(kills)]],
  eye: new THREE.Vector3(0, 4.2, 5.5), look: new THREE.Vector3(0, 1.5, -9),
}, `I scored ${score} and reached wave ${wave} of the zombie attack in Wafer Games. Can you beat that?`));

/** The next sensible step, for scripts: toss at the nearest zombie, or move a FOUP along. */
function autoStep() {
  if (trigger.aiming) {
    trigger.shoot();
    return;
  }
  if (robot.loaded >= 0) {
    if (cell.busy) return;
    const z = zombies.walking.filter((o) => o.exposed).sort((a, b) => a.distance - b.distance)[0];
    if (z) void tosses.toss(THREE.MathUtils.clamp(z.distance / REACH, 0.15, 1), 0.5, Math.atan2(z.position.x, -z.position.z));
    return;
  }
  if (cell.step()) return;
  if (!lots.ordered && cell.has('empty')) lots.orderAny();
}

/* ---------- Loop ---------- */
const rig = new Rig();
/** Pixels taken by the progress bar, the FOUP buttons and the row of weapons. */
const resize = (portrait: boolean) => rig.place(portrait, cell.stations.length || 1,
  lots.choice ? 182 : 122, WEAPONS.some((w) => progress.level(w)) ? ui.hint.parentElement!.clientWidth > 520 ? 92 : 72 : 0);

function update(dt: number) {
  updateTweens(dt);
  if (phase === 'wave' || phase === 'cleared') lasted += dt;
  if (phase === 'wave') runWave(dt);
  if (phase === 'wave') clockHeld(dt);
  zombies.update(dt);
  if (ionizer.update(dt, zombies)) sfx.ion();
  trigger.update();
  splats.update(dt);
  beacons.update(dt, phase === 'over' || boss ? 2 : phase === 'wave' ? 1 : 0);
  weapons.update(dt);
  tosses.update(dt);
  cell.update(dt);
  traffic.update(dt);
  shake = Math.max(0, shake - dt);
  rig.follow(dt, cell);
  camera.position.copy(rig.eye);
  if (shake > 0) camera.position.add(v3.randomDirection().multiplyScalar(shake * 0.5));
  camera.lookAt(rig.look);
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
  trigger.draw(phase !== 'tree' && phase !== 'over');
}

export const defense: Mode = {
  root, hud: $('hud-defense'), start: enter, stop: reset, update, resize, down, move, up, key, cancel,
  between: () => phase === 'tree' || phase === 'over',
  renew() { if (phase === 'tree') openTree(); }, // After a run, the button to the upgrades does it.
};

// Lets a script play faster than real time, to check the balance and take screenshots.
if (import.meta.env.DEV) {
  Object.assign(window, {
    game: {
      update, camera, eye: rig.eye, look: rig.look, autoStep, toss: tosses.toss, fire: trigger.fire, startRun, openTree, startWave, lots, robot, weapons, guards, ionizer, zombies, strollers, progress, scores, tree,
      get boss() { return boss; },
      /** Whether the curve of a swipe is shown. */
      get curving() { return curve.line.visible; },
      get stations() { return cell.stations; },
      get state() { return { phase, wave, score, earned, kills, bonked, horde, toSpawn, gentle, walking: zombies.walking.length }; },
      set wave(n: number) { wave = n; refresh(); },
      set score(n: number) { score = n; refresh(); },
    },
  });
}
