import * as THREE from 'three';
import { AT, award, checkProgress, countBonk } from './achievements';
import { groundAt, headingOf, makeAimLine, makeCurve, MAX_YAW, Rig } from './aim';
import { Beacons } from './alarm';
import { sfx } from './audio';
import { ASSIST, BLAST_R, BOSS_HIT, BOSS_RAM, BOSS_THROW, bossPlan, canSneak, GENTLE, type GuardId, HEADSHOT, isBossWave, kindFor, KINDS, LASER, LOCK, MASK, OHT, PAUSE, RAM_YIELD, reward, RICOCHET, SILICON, sneakPlan, SPREAD, TAIKO_HITS, wavePlan, waveRam, type Way, type ZombieKind } from './balance';
import { begin as beginForBoard, record as recordForBoard, reportResult } from './board';
import { Cell } from './cell';
import { count, track } from './diagnostics';
import { HALF_WIDTH, UNITS_PER_M } from './fab';
import { aimAt, ARC_ROOM, bendOf, curveTo, fitBend, FLAT, stepFlight, veer } from './flight';
import { Guards, Ionizer } from './guards';
import { type Carrier, Carriers, CRUSH_R } from './oht';
import { ICONS } from './icons';
import { lots } from './lots';
import { gb, progress } from './progress';
import { scores } from './scores';
import { $, aimSun, camera, canvas, castFrom, isPortrait, markKey, type Mode, popUp, powerOf, readNumber, readSwipe, type Sample, sampleOf, saveNumber, setMood, shared, TAP_PX } from './stage';
import { shareResult } from './share';
import { Splats } from './splat';
import { Strollers } from './stroll';
import { cancelTweens, updateTweens, wait } from './tween';
import { tree } from './tree';
import { Debris, type Wafer, WAFER_R } from './wafer';
import { explode, Weapons } from './weapons';
import { turn } from './suit';
import { bearing, type Cause, type Zombie, Zombies } from './zombies';

const ui = {
  wave: $('wave'), score: $('score'), ram: $('ram'), best: $('best'), ...shared,
  banner: $('banner'), pops: $('pops'), flash: $('flash'),
  laser: $('laser') as HTMLButtonElement, xray: $('xray') as HTMLButtonElement, litho: $('litho') as HTMLButtonElement, cryo: $('cryo') as HTMLButtonElement, killall: $('killall') as HTMLButtonElement,
  emo: $('emo') as HTMLButtonElement, lock: $('lock') as HTMLButtonElement,
  boss: $('boss'), bossName: $('boss-name'), bossBar: $('boss-bar'),
  bonks: $('bonks'), bonkText: $('bonk-text'), bonkBar: $('bonk-bar'),
  over: $('over'), overText: $('over-text'), overRam: $('over-ram'), overBoard: $('over-board'), again: $('again'),
};

const zombies = new Zombies();
/** Zombies behind the menu, before a game is started; `main.ts` runs them. */
export const strollers = new Strollers(zombies);
const splats = new Splats();
const beacons = new Beacons();
const oht = new Carriers(7.2, -7.2, OHT.lines, OHT.pace, OHT.gap, crushed);
const weapons = new Weapons(zombies, hit);
const guards = new Guards(guard);
const ionizer = new Ionizer();
const aimLine = makeAimLine(), curve = makeCurve();
const root = new THREE.Group();
const cell = new Cell(root, {
  supply: () => lots.take(),
  onHeld: () => { if (phase === 'ready') startWave(); },
  onThrown: (wafer, v) => {
    count(wafer.kind ?? 'silicon');
    const counted = phase === 'wave' ? tally : null;
    if (counted) {
      counted.tossed++;
      counted.flying++;
    }
    const locked = marked;
    marked = null;
    const aloft = locked ? null : wanted;
    wanted = null;
    flights.push({ carrier: aloft, wafer, v, struck: new Set(), dropped: 0, tally: counted, locked: !!locked, mark: locked, curve: locked ? 0 : curveOf(wafer.position, v), bounces: wafer.kind === 'taiko' ? progress.level('taikomask') : wafer.kind ? 0 : progress.level('mask') });
  },
});
const { robot } = cell;
/** Explosions in progress. */
const effects = new THREE.Group();
root.add(zombies.root, splats.mesh, beacons.root, oht.root, weapons.root, guards.root, ionizer.root, aimLine, curve.line, effects);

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
/** The weapon being aimed, and where on screen it points: at the nearest zombie until the pointer has been moved. */
let aim: { weapon: 'laser' | 'xray'; at: { x: number; y: number } | null; held: boolean } | null = null;
/** The wafers tossed in one wave. Some may still fly when it is cleared. */
type Tally = { wave: number; tossed: number; flying: number; missed: number; cleared: boolean };
/** struck: everyone this wafer has already hit; dropped: how many of them went down; curve: radians it turns right per unit of ground; bounces: how many times the floor will not break it; locked: tossed with the target lock, so whatever it hits, it hits the head; mark: whose head it flies at now; carrier: the overhead carrier it was sent up to; delivered: whether it has knocked one down. */
type Flight = { wafer: Wafer; v: THREE.Vector3; struck: Set<Zombie>; dropped: number; tally: Tally | null; curve: number; bounces: number; locked: boolean; mark: Zombie | null; carrier: Carrier | null; delivered?: boolean };
/** Whom or what the TAIKO wafer that is being tossed curves to. */
let bound: Zombie | { x: number; z: number } | null = null;
/** Whose head the wafer that is being tossed goes for, with the target lock. */
let marked: Zombie | null = null;
/** The overhead carrier that the wafer being tossed goes up to. */
let wanted: Carrier | null = null;
/** Whether a carrier has been knocked down in this run. */
let unhooked = false;
let flights: Flight[] = [];
let debris: Debris[] = [];
const MAX_DEBRIS = 5;
const BEST_KEY = 'wafer-games.best-score-2';
let best = readNumber(BEST_KEY);
/** Whether the run that just ended set the best score. */
let record = false;

/* What the achievements need to know about the current wave. */
let tally: Tally = { wave: 1, tossed: 0, flying: 0, missed: 0, cleared: false };
/** Whether anything but wafers was used: a weapon fired, or a safety device that struck the boss. */
let helped = false;
const tripped = new Set<GuardId>();
/** Whom each weapon has dropped since it was last fired. */
const volley: Partial<Record<Cause, ZombieKind[]>> = {};
/** Seconds each wafer has been on the robot. */
const heldFor = new Map<Wafer, number>();
function newWave() {
  tally = { wave, tossed: 0, flying: 0, missed: 0, cleared: false };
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
/** Every port stands empty, and nothing is on order. */
const needsOrder = () => !lots.ordered && cell.stations.every((s) => s.state === 'empty');
function hintText() {
  if (phase === 'tree' || phase === 'over') return '';
  if (aim) return aim.weapon === 'laser' ? 'Tap a zombie: the laser takes three' : 'Tap where to fire the X-ray';
  if (cell.hovered) return cell.hovered.label;
  if (cell.ready) {
    const held = robot.arms[robot.loaded].wafer!;
    if (held.kind) return held.label;
    if (wave === OHT.wave && oht.targets.length && !unhooked) return 'Swipe through the overhead carrier to drop it';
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
  for (const f of flights) f.wafer.removeFromParent();
  for (const d of debris) d.dispose();
  flights = [];
  debris = [];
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
  aim = bound = marked = wanted = null;
  unhooked = false;
  oht.reset(false);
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
  if (wave >= OHT.wave && !oht.on) oht.reset(true);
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
  tally.cleared = true;
  checkYield(tally);
  banner(`Wave ${wave} cleared, +${gb(gained)}`);
  sfx.chime();
  await wait(PAUSE);
  wave++;
  startWave();
}
/** A wave without a miss counts once its last wafer has landed. */
function checkYield(t: Tally) {
  if (t.cleared && !t.flying && !t.missed && t.tossed >= AT.yieldTosses && t.wave >= AT.yieldWave) award('yield');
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
  endAim();
  swipe = null;
  aimLine.visible = curve.line.visible = false;
  shake = 0.6;
  sfx.over();
  document.body.classList.add('lost');
  record = score > best && !progress.cheating;
  if (record) {
    best = score;
    saveNumber(BEST_KEY, best);
  }
  scores.addRun({ score, wave, kills, ram: earned, upgrades: progress.count });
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
/** Whether the wafer that hits now was tossed with the target lock: that takes no skill. */
let guided = false;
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
  if (cause === 'headshot' && !guided) award('headshot');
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
}
const SHOUTS: Record<Cause, string[]> = {
  wafer: ['SPLAT!', 'CRACK!', 'SMASH!', 'BONK!'], headshot: ['HEADSHOT!'], blast: ['BOOM!', 'KABOOM!'], laser: ['SIZZLE!', 'TOASTY!'], xray: ['ZAP!', 'BZZT!'], litho: ['EXPOSED!', 'PRINTED!'], guard: ['HALT!', 'NO ENTRY!'], oht: ['DELIVERED!', 'SPECIAL DELIVERY!'], killall: ['KILLED!', 'RUN!'],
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
/** An overhead carrier has come down, on everyone who was there. */
function crushed(at: THREE.Vector3) {
  sfx.crash();
  shake = 0.9;
  if (phase === 'over') return;
  for (const z of zombies.walking.filter((o) => o.exposed)) {
    const dir = new THREE.Vector2(z.position.x - at.x, z.position.z - at.z);
    if (dir.length() > CRUSH_R + z.girth - 1) continue;
    if (hit(z, z === boss ? BOSS_HIT.oht : Infinity, 'oht', dir)) award('oht-zombie');
  }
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
function flash(color: string) {
  ui.flash.style.background = color;
  ui.flash.animate([{ opacity: 0.55 }, { opacity: 0 }], { duration: 450, easing: 'ease-out' });
}
/** The first five have the keys 1 to 5. */
const WEAPONS = ['laser', 'xray', 'litho', 'cryo', 'killall', 'emo', 'lock'] as const, KEYED = 5;
/** The laser and the X-ray are aimed first; asking for the same one again puts it away. The others need no aim. */
function fire(which: (typeof WEAPONS)[number]) {
  if (phase !== 'wave') return;
  if (which === 'litho') {
    begin(which);
    if (weapons.fireLitho()) {
      used(which);
      sfx.litho(weapons.litho.burst);
    }
  } else if (which === 'cryo') {
    begin(which);
    if (weapons.fireCryo()) {
      used(which);
      sfx.freeze();
      flash('#bfeaff');
    }
  } else if (which === 'emo') {
    begin(which);
    if (weapons.fireEmo()) {
      used(which);
      sfx.emo();
      flash('#ff5a4a');
      shake = 0.4;
    }
  } else if (which === 'lock') {
    begin(which);
    if (weapons.fireLock()) {
      used(which);
      sfx.lock();
      banner('Target lock!');
    }
  } else if (which === 'killall') {
    begin(which);
    if (weapons.fireKillAll()) {
      used(which);
      const all = volley.killall!;
      if (all.length === 1 && all[0] !== 'boss') award('fly');
      sfx.killall();
      flash('#3f74d8');
      shake = 0.8;
    }
  } else {
    const again = aim?.weapon === which;
    endAim();
    if (again || !weapons[which].ready) return;
    swipe = null;
    aimLine.visible = curve.line.visible = false;
    cell.hovered = null;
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
    const targets = laserTargets();
    if (targets.length) begin('laser');
    if (!weapons.fireLaser(targets)) { // Nobody there yet: keep aiming.
      aim.held = false;
      return;
    }
    used('laser');
    sfx.laser(weapons.laser.burst);
  } else {
    begin('xray');
    if (weapons.fireXray(xrayYaw())) {
      used('xray');
      sfx.xray();
      flash('#9fefff');
    }
  }
  endAim();
}

/* ---------- Robot ---------- */
/** Nudges the throw onto a zombie that is nearly in line. */
function assist(yaw: number) {
  let off = ASSIST[progress.level('align')] + (robot.arms[robot.loaded]?.wafer?.kind ? 0 : SILICON.aim[progress.level('wafer')]);
  let result = yaw;
  for (const z of zombies.walking) {
    if (!z.exposed) continue;
    const d = turn(yaw, Math.atan2(z.position.x, -z.position.z));
    if (Math.abs(d) < Math.abs(off)) { off = d; result = yaw + d; }
  }
  return result;
}
/* A TAIKO wafer flies a curve like that of the swipe, which ends where the finger does. */
/** How near and how far away a curve may end, how far to the side it may go, and how far from its end it still finds a zombie. */
const CURVE = { near: 12, far: 90, room: ARC_ROOM, catch: 15 };
const curving = () => robot.arms[robot.loaded]?.wafer?.kind === 'taiko';
const reachOf = (x: number, y: number) => THREE.MathUtils.clamp(groundAt(x, y)?.length() ?? CURVE.far, CURVE.near, CURVE.far);
const pointAt = (yaw: number, distance: number) => ({ x: Math.sin(yaw) * distance, z: -Math.cos(yaw) * distance });
/** Of those nearly in line, the one closest to the end of the curve, so that a wafer can go around the ones in front. */
function endOf(yaw: number, reach: number) {
  const off = ASSIST[progress.level('align')], gap = (z: Zombie) => Math.abs(z.distance - reach);
  return zombies.walking
    .filter((z) => z.exposed && gap(z) < CURVE.catch && Math.abs(turn(yaw, Math.atan2(z.position.x, -z.position.z))) < off)
    .sort((a, b) => gap(a) - gap(b))[0];
}
/**
 * The carrier that a swipe along these points on the screen ends on or passes through, as a flick of a thumb does,
 * and that a wafer will not meet over the tools at the sides. Of several, the nearest.
 */
function carrierAt(path: Sample[]) {
  const half = innerHeight / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  let found: Carrier | null = null, nearest = Infinity;
  for (const car of oht.targets) {
    const distance = camera.position.distanceTo(oht.ahead(car, 0, carrierPos));
    if (distance > nearest || Math.abs(oht.ahead(car, 0.8, v3).x) > HALF_WIDTH - 1.5) continue;
    oht.ahead(car, 0, v3).project(camera);
    const px = half / distance, x = (v3.x + 1) * 0.5 * innerWidth, y = (1 - v3.y) * 0.5 * innerHeight, wide = 1.5 * px + 28, high = 1.8 * px + 24;
    const through = v3.z < 1 && path.some((to, i) => {
      const from = path[Math.max(0, i - 1)], steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 8) || 1;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        if (Math.abs(from.x + (to.x - from.x) * t - x) < wide && Math.abs(from.y + (to.y - from.y) * t - y) < high) return true;
      }
      return false;
    });
    if (through) {
      found = car;
      nearest = distance;
    }
  }
  return found;
}
const carrierPos = new THREE.Vector3();
/** Where to throw from p at this speed to meet the carrier. */
const meet = (car: Carrier, p: THREE.Vector3, speed: number) => oht.ahead(car, Math.hypot(car.x - p.x, car.z - p.z) / speed, carrierPos);
/** Takes a wafer up to the carrier it was tossed at, unless that is gone. */
function climb(f: Flight) {
  if (!f.carrier || !oht.cars.includes(f.carrier)) return;
  const p = f.wafer.position, speed = Math.hypot(f.v.x, f.v.z), to = meet(f.carrier, p, speed);
  aimAt(f.v, p, to, speed, to.y);
}
/** bend and reach: how much the swipe is bent, and how far away it ends; only for TAIKO wafers. */
async function toss(power: number, loft: number, aim: number, bend = 0, reach = CURVE.far, carrier: Carrier | null = null) {
  if (!cell.ready) return;
  // Whoever swipes at a carrier gets it: neither the target lock nor the aligner takes the wafer elsewhere.
  const aloft = carrier && oht.cars.includes(carrier) ? carrier : null;
  marked = !aloft && weapons.lock.burst > 0 ? inLine(aim) : null;
  if (marked) {
    await cell.toss(1, loft, Math.atan2(marked.position.x, -marked.position.z), FLAT);
  } else if (aloft) {
    wanted = aloft;
    const to = meet(aloft, robot.root.position, 50);
    await cell.toss(Math.max(power, 0.5), loft, Math.atan2(to.x, -to.z), FLAT);
  } else if (bend && curving()) {
    const z = endOf(aim, reach), end = z ? { x: z.position.x, z: z.position.z } : pointAt(aim, reach);
    const way = fitBend(bend, end, CURVE.room);
    bound = z ?? end;
    // Fast enough for the whole way, as the line on the floor has promised.
    const long = Math.hypot(end.x, end.z) * (way ? way / Math.sin(way) : 1);
    await cell.toss(Math.max(power, Math.min(1, long / REACH)), loft, Math.atan2(end.x, -end.z) + way, FLAT);
  } else await cell.toss(power, loft, assist(aim), FLAT);
}
/** For the target lock: the zombie most in line with a toss, however far off. */
const inLine = (yaw: number) => {
  const off = (z: Zombie) => Math.abs(turn(yaw, Math.atan2(z.position.x, -z.position.z)));
  return zombies.walking.filter((z) => z.exposed).sort((a, b) => off(a) - off(b) || a.distance - b.distance)[0] ?? null;
};
/** Keeps a wafer on its way to the head that it was tossed at, or to the nearest one when others were faster. */
function home(f: Flight) {
  const p = f.wafer.position;
  if (!f.mark || f.struck.has(f.mark) || !zombies.walking.includes(f.mark)) f.mark = f.struck.size ? null : nearestTo(p, Infinity, f)?.z ?? null;
  if (f.mark) aimAt(f.v, p, f.mark.position, Math.max(LOCK.speed, Math.hypot(f.v.x, f.v.z)), f.mark.crown);
}
/** How far a flat throw with full power surely gets, in units; less power gets as much less far. */
const REACH = 80;
/** The curve of a wafer that has just left the robot at p. A zombie comes nearer meanwhile, so the wafer meets it on its way. */
function curveOf(p: THREE.Vector3, v: THREE.Vector3) {
  const to = bound;
  bound = null;
  if (!to) return 0;
  if (!('approach' in to)) return curveTo(p, v, to);
  const { x, z } = to.position, ground = Math.hypot(v.x, v.z) * 0.95, left = ground / (ground + to.approach);
  return curveTo(p, v, { x: x * left, z: z * left });
}
function shatter(f: Flight, normal: THREE.Vector3) {
  const { wafer, v } = f;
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
    for (const { z, dir } of around(at, radius)) {
      f.struck.add(z);
      if (hit(z, 3, 'blast', dir)) f.dropped++;
    }
    if (f.dropped >= AT.blast) award('blast');
  }
  if (f.tally) {
    f.tally.flying--;
    if (!f.struck.size && !f.delivered) f.tally.missed++;
    checkYield(f.tally);
  }
}
function around(at: THREE.Vector3, radius: number) {
  return zombies.walking
    .map((z) => ({ z, dir: new THREE.Vector2(z.position.x - at.x, z.position.z - at.z) }))
    .filter(({ dir }) => dir.length() < radius);
}
const nearestTo = (p: THREE.Vector3, range: number, f: Flight) =>
  around(p, range).filter(({ z }) => z.exposed && !f.struck.has(z)).sort((a, b) => a.dir.length() - b.dir.length())[0];
/** Sends a ricochet wafer on to the closest zombie it has not hit yet. Returns false when there is none. */
function bounce(f: Flight) {
  const p = f.wafer.position;
  if (f.struck.size > RICOCHET.bounces) return false;
  const next = nearestTo(p, RICOCHET.range, f);
  if (!next) return false;
  aimAt(f.v, p, next.z.position, RICOCHET.speed, f.locked ? next.z.crown : undefined);
  sfx.bounce();
  return true;
}
/** Returns whether the wafer is still in the air. */
function fly(f: Flight, dt: number) {
  const p = f.wafer.position;
  if (f.locked && phase !== 'over') home(f);
  climb(f);
  if (f.curve) veer(f.v, f.curve * Math.hypot(f.v.x, f.v.z) * dt);
  stepFlight(p, f.v, dt);
  f.wafer.rotateY(13 * dt);
  const victim = phase === 'over' ? undefined : zombies.touching(p, f.struck, f.wafer.kind ? 0 : SILICON.wide[progress.level('wafer')]);
  if (victim) {
    const { kind } = f.wafer;
    f.struck.add(victim);
    const head = f.locked || victim.headAt(p.y);
    guided = f.locked;
    if (hit(victim, (kind === 'sic' ? 3 : kind === 'taiko' ? TAIKO_HITS : 1) * (head ? HEADSHOT : 1), head ? 'headshot' : 'wafer', new THREE.Vector2(f.v.x, f.v.z))) f.dropped++;
    if (kind === 'sic' && f.dropped >= AT.sic) award('sic');
    if (kind === 'ricochet' && f.struck.size > RICOCHET.bounces) award('altic');
    if (kind === 'sic' || (kind === 'ricochet' && bounce(f))) return true;
    shatter(f, new THREE.Vector3(-f.v.x, 0, -f.v.z).normalize());
  } else if (phase !== 'over' && oht.hit(p)) {
    f.delivered = unhooked = true;
    sfx.unhook();
    shatter(f, new THREE.Vector3(0, -1, 0));
  } else if (p.y <= 0.03) {
    p.y = 0.03;
    if (f.bounces) {
      f.bounces--;
      f.v.multiplyScalar(MASK.keep).setY(MASK.up);
      sfx.bounce();
      return true;
    }
    shatter(f, new THREE.Vector3(0, 1, 0));
  } else if (Math.abs(p.x) > HALF_WIDTH - WAFER_R) {
    shatter(f, new THREE.Vector3(-Math.sign(p.x), 0, 0));
  } else return true;
  return false;
}

/* ---------- Input ---------- */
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
    aimLine.visible = curve.line.visible = false;
    if (phase === 'over' || robot.loaded < 0 || dy >= -TAP_PX) return;
    const yaw = headingOf(dx, dy), reach = reachOf(e.clientX, e.clientY);
    const bend = curving() ? fitBend(bendOf(swipe), pointAt(yaw, reach), CURVE.room) : 0;
    const line = bend ? curve.line : aimLine;
    if (bend) curve.set(bend, reach);
    aimLine.material.color.set(carrierAt(swipe) ? 0x5dff9b : 0xffc247);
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
  const n = code.startsWith('Digit') ? Number(code.slice(5)) : 0, button = n > 0 && n <= KEYED && ui[WEAPONS[n - 1]];
  if (button && !button.hidden) button.click();
}
function cancel() {
  endAim();
  swipe = null;
  aimLine.visible = curve.line.visible = false;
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
  aimLine.visible = curve.line.visible = false;
  if (phase === 'over' || phase === 'tree') return;
  const { dx, dy, speed } = readSwipe(path, sampleOf(e));
  if (Math.hypot(dx, dy) < TAP_PX) {
    cell.tapAt(e);
    return;
  }
  if (dy > -TAP_PX) return;
  void toss(powerOf(speed), THREE.MathUtils.clamp(Math.hypot(dx, dy) / innerHeight / 0.7, 0, 1), headingOf(dx, dy), bendOf([...path, sampleOf(e)]), reachOf(e.clientX, e.clientY), carrierAt([...path, sampleOf(e)]));
}
/** The number on each weapon. */
const counts = {} as Record<(typeof WEAPONS)[number], HTMLElement>;
for (const [n, which] of WEAPONS.entries()) {
  if (n < KEYED) markKey(ui[which], String(n + 1));
  ui[which].append(counts[which] = document.createElement('em'));
  if (which !== 'killall') ui[which].querySelector('i')!.insertAdjacentHTML('afterend', `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[which]}"/></svg>`);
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

/** The next sensible step, for scripts: toss at the nearest zombie, or move a FOUP along. */
function autoStep() {
  if (aim) {
    shoot();
    return;
  }
  if (robot.loaded >= 0) {
    if (cell.busy) return;
    const z = zombies.walking.filter((o) => o.exposed).sort((a, b) => a.distance - b.distance)[0];
    if (z) void toss(THREE.MathUtils.clamp(z.distance / REACH, 0.15, 1), 0.5, Math.atan2(z.position.x, -z.position.z));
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
  takeAim();
  splats.update(dt);
  beacons.update(dt, phase === 'over' || boss ? 2 : phase === 'wave' ? 1 : 0);
  weapons.update(dt);
  for (let i = 0; i < 4; i++) flights = flights.filter((f) => fly(f, dt / 4));
  for (const d of debris) d.update(dt);
  cell.update(dt);
  oht.update(dt, (z) => !!boss && Math.abs(boss.position.z - z) < 10); // The head of a boss is as high as the rails.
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
  for (const which of WEAPONS) {
    const t = weapons[which], b = ui[which];
    b.hidden = !t.level || phase === 'over' || phase === 'tree';
    b.disabled = !t.ready;
    b.setAttribute('aria-pressed', String(aim?.weapon === which));
    const running = (which === 'emo' || which === 'lock') && t.burst > 0;
    b.classList.toggle('running', running);
    b.style.setProperty('--charge', String(running ? t.burst / t.span : t.charge));
    // Seconds it still lasts, waves until it is ready again, or how often it can still be used.
    const text = running ? `${Math.ceil(t.burst)} s` : t.rest ? `${t.rest} w` : which === 'killall' || t.shots === Infinity ? '' : String(t.shots);
    if (counts[which].textContent !== text) {
      counts[which].textContent = text;
      b.title = t.rest && !running ? `Ready in ${t.rest} ${t.rest === 1 ? 'wave' : 'waves'}` : Number.isFinite(t.shots) ? `${t.shots} left in this run` : '';
    }
  }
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
      update, camera, eye: rig.eye, look: rig.look, autoStep, toss, fire, startRun, openTree, startWave, lots, robot, weapons, guards, ionizer, oht, zombies, strollers, progress, scores, tree,
      get boss() { return boss; },
      /** Whether the curve of a swipe is shown. */
      get curving() { return curve.line.visible; },
      get stations() { return cell.stations; },
      get state() { return { phase, wave, score, earned, kills, bonked, horde, toSpawn, gentle, walking: zombies.walking.length }; },
      set wave(n: number) { wave = n; refresh(); },
    },
  });
}
