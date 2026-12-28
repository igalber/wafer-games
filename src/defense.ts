import * as THREE from 'three';
import { AT, award, checkProgress, countBonk, newRun } from './achievements';
import { headingOf, makeAimLine, makeCurve, Rig } from './aim';
import { Beacons } from './alarm';
import { sfx } from './audio';
import { BOSS_HIT, BOSS_RAM, BOSS_THROW, bossPlan, canSneak, GENTLE, type GuardId, HEADSHOT, isBossWave, kindFor, KINDS, LASER, NIGHT, nightBoss, nightPlan, NODES, NODES_FROM, OHT, PAUSE, raidPlan, RAM_YIELD, reward, SHRINK_FROM, sneakPlan, SPREAD, wavePlan, waveRam, type Way, type ZombieKind } from './balance';
import { begin as beginForBoard, record as recordForBoard, reportResult } from './board';
import { Cell } from './cell';
import { count, track } from './diagnostics';
import { tell } from './dismiss';
import { UNITS_PER_M } from './fab';
import { bendOf } from './flight';
import { Guards, Ionizer, type IonizerNews } from './guards';
import { ICONS } from './icons';
import { drawMove, offerMove } from './move';
import { Carriers, CRUSH_R } from './oht';
import { lots } from './lots';
import { gb, nodes, nodesKnown, progress } from './progress';
import { nightOpen, scores } from './scores';
import { $ } from './dom';
import { aimSun, camera, canvas, isPortrait, type Mode, popUp, powerOf, readSwipe, type Sample, sampleOf, setMood, shared, TAP_PX } from './stage';
import { read, readNumber, SAVED, saveNumber, write } from './storage';
import { shareResult } from './share';
import { Splats } from './splat';
import { Strollers } from './stroll';
import { cancelTweens, updateTweens, wait } from './tween';
import { tree } from './tree';
import type { Wafer } from './wafer';
import { explode, Weapons } from './weapons';
import { clockText } from './world';
import { makeTosses, REACH, reachOf } from './toss';
import { makeTrigger, WEAPONS } from './trigger';
import { type Cause, type Zombie, Zombies } from './zombies';
import type { BadgeId } from './badges';

/** The hidden line of each kind of zombie, earned by bonking one. */
const KIND_BADGE: Record<Exclude<ZombieKind, 'boss'>, BadgeId> = {
  walker: 'kw', toxic: 'kt', radiated: 'kr', frozen: 'kf', plasma: 'kp', shocked: 'ks', saboteur: 'kx',
};

const ui = {
  wave: $('wave'), score: $('score'), ram: $('ram'), best: $('best'), ...shared,
  banner: $('banner'), pops: $('pops'),
  boss: $('boss'), bossName: $('boss-name'), bossBar: $('boss-bar'),
  bonks: $('bonks'), bonkText: $('bonk-text'), bonkBar: $('bonk-bar'), raid: $('raid'),
  again: $('again'), nightRun: $('night-run'),
  over: $('over'), overText: $('over-text'), overRam: $('over-ram'), overShrink: $('over-shrink'), overBoard: $('over-board'), overInvite: $('over-invite'),
};

const zombies = new Zombies();
/** Zombies behind the menu, before a game is started; `main.ts` runs them. */
export const strollers = new Strollers(zombies);
const splats = new Splats();
const beacons = new Beacons();
const oht = new Carriers(7.2, -7.2, OHT.lines, OHT.pace, OHT.gap, crushed);
const weapons = new Weapons(zombies, hit);
const guards = new Guards(guard);
const ionizer = new Ionizer(ionizerNews);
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
root.add(zombies.root, splats.mesh, beacons.root, oht.root, weapons.root, guards.root, ionizer.root, aimLine, curve.line, effects);
const jolt = (strength: number) => { shake = strength; };
const tosses = makeTosses({ root, effects, cell, zombies, weapons, oht, hit, jolt, over: () => phase === 'over', unhooked: () => { unhooked = true; } });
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
/** Whether this run is the Night Shift: a single endless `wave` that goes by `nightPlan`, with `lasted` as its clock. It ranks by time, so nothing in it has a score. */
let night = false;
let wave = 1;
/** As this run node, whatever another tab does meanwhile: its technology node, a place in NODES, whether the player had left one before, and whether the next one was open already. */
let node = 0, again = false, couldMove = false;
let toSpawn = 0, spawnIn = 0;
/** Seconds until the next one may come in behind the ionizer, and the ways that were used in this run. */
let sneakIn = 0;
const breached = new Set<Way>();
/** Which zombies of this wave, or surge of the night, go for the ionizer, and how many have come in it so far. */
let raiders: number[] = [], sent = 0;
let boss: Zombie | null = null;
/** The wave whose boss came last, or to which one of the night belongs. */
let bossWave = 0;
/** In the night: the surge under way, how many bosses have come, and seconds until the next one. */
let surge = 0, bosses = 0, bossIn = 0;
/** In the night: RAM that has come up since the last one came in, and what those who are here bring. */
let owed = 0, bounty = new WeakMap<Zombie, number>();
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
/** Whether a carrier has been knocked down in this run. */
let unhooked = false;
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
let heldFor = new WeakMap<Wafer, number>();
function newWave() {
  tosses.newWave(wave);
  helped = false;
  tripped.clear();
  heldFor = new WeakMap();
}

function refresh() {
  ui.wave.textContent = night ? clockText(lasted) : String(wave);
  ui.score.textContent = String(night ? kills : score);
  ui.ram.textContent = gb(earned);
  ui.best.textContent = night ? clockText(Math.max(best, lasted)) : String(Math.max(best, score));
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
    if (wave === OHT.wave && oht.targets.length && !unhooked) return 'Swipe through the overhead carrier to drop it';
    return wave === 1 && !night ? 'Swipe toward a zombie: faster flies farther' : '';
  }
  if (cell.busy) return '';
  if (needsOrder()) return 'Choose the next FOUP';
  if (night ? phase !== 'ready' : wave > 1) return '';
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
/** Clears the floor and sets up the robot with the upgrades bought so far, for a run of waves or for the Night Shift. */
function reset(nightly = false) {
  cancelTweens(); // Abandons every running sequence.
  progress.renew();
  night = nightly;
  node = progress.node;
  again = progress.again;
  couldMove = progress.shrinkable;
  const turn = night ? NIGHT.turn : 0;
  for (const [b, name] of [[ui.wave, night ? 'Time' : 'Wave'], [ui.score, night ? 'Bonked' : 'Score']] as const) b.previousElementSibling!.textContent = name;
  ui.wave.parentElement!.classList.toggle('clock', night);
  tosses.clear();
  effects.clear();
  ui.pops.replaceChildren();
  ui.banner.classList.remove('show');
  strollers.clear();
  zombies.clear();
  splats.clear();
  boss = null;
  setMood(true);
  weapons.reset(progress.level, progress.stock, turn);
  guards.reset((id) => progress.level(id) > 0, turn);
  ionizer.reset(progress.level('ionizer') > 0, turn);
  unhooked = false;
  oht.reset(false);
  trigger.clear();
  best = night ? scores.bestNight : readNumber(BEST_KEY);
  spare = 0;
  gentle = progress.wave <= GENTLE.until;
  score = earned = gained = kills = lasted = toSpawn = bonked = horde = surge = bosses = owed = 0;
  bossIn = NIGHT.boss.first;
  bounty = new WeakMap();
  breached.clear();
  lots.reset();
  wave = night ? 1 : progress.firstWave;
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
  ui.nightRun.hidden = !nightOpen();
  tree.open();
  tellNight();
}
/** Says once that the Night Shift is open, at the first visit to the upgrades since. */
function tellNight() {
  // The upgrades are also opened behind the menu, which covers them at once: the player is not there then.
  queueMicrotask(() => {
    if ($('menu').hidden && phase === 'tree' && nightOpen() && !progress.cheating && !read(SAVED.nightTold.name) && !nightNews.open) nightNews.showModal();
  });
}
const nightNews = $('night-news') as HTMLDialogElement;
$('night-news-close').addEventListener('click', () => nightNews.close());
nightNews.addEventListener('keydown', (e) => e.stopPropagation()); // Escape closes it, and must not open the menu too.
nightNews.addEventListener('close', () => write(SAVED.nightTold.name, '1'));
function startRun(nightly = false) {
  newRun();
  reset(nightly);
  phase = 'ready';
}
/** Until the first RAM is earned there is nothing to buy, so a new player goes straight into a run. Whoever has left a node sees the upgrades of the new one first. */
function enter() {
  if (progress.lifetime || progress.unlocked || progress.again) openTree();
  else startRun();
}
function callBoss(n: number) {
  const plan = bossPlan(n, node);
  bossWave = n;
  boss = zombies.spawnBoss(plan.speed, Math.round(plan.hp * (night ? NIGHT.boss.hp : 1)), plan.look);
  ui.bossName.textContent = plan.name;
  banner(`Boss: ${plan.name}`);
  sfx.roar();
}
function startWave() {
  if (night) return startNight();
  if (wave === AT.debtWave && Object.values(progress.stocked).every((n) => !n)) award('td');
  phase = 'wave';
  beginForBoard('defense', wave === 1);
  toSpawn = horde = paying = wavePlan(wave, gentle, node).count;
  worth = waveRam(wave) / paying;
  gained = 0;
  weapons.nextWave();
  bonked = 0;
  spawnIn = 0.5;
  sneakIn = sneakPlan(wave).gap;
  newWave();
  if (wave >= AT.legacyWave && progress.count <= 1) award('legacy');
  guards.arm();
  ionizer.repair();
  sendRaiders(wavePlan(wave, false, node).count);
  if (wave >= OHT.wave && !oht.on) oht.reset(true);
  if (isBossWave(wave)) {
    horde++;
    callBoss(wave);
  } else banner(`Wave ${wave}`);
  sfx.alarm();
  refresh();
}
/** Chooses the saboteurs among the next zombies. */
function sendRaiders(count: number) {
  sent = 0;
  raiders = raidPlan(level(), count, progress.level('ionizer') > 0);
}
function startNight() {
  phase = 'wave';
  beginForBoard('night', true);
  oht.reset(true); // A night begins harder than the wave from which the carriers cross.
  spawnIn = 0.5;
  sneakIn = sneakPlan(level()).gap;
  newWave();
  refresh();
}
/** How hard it is now, as the number of a wave: which kinds come, and which ways in are open. */
const level = () => (night ? nightPlan(lasted).level : wave);
/** Brings one in through the floor or the ceiling. Returns null when the floor is full. */
function sneak(speed: number, ways: Way[]) {
  const way = ways[Math.floor(Math.random() * ways.length)], kind = kindFor(level());
  const z = zombies.spawn(speed, canSneak(kind) ? kind : 'walker', undefined, way, NODES[node].tough);
  if (!z) return null;
  sfx.hatch();
  if (!breached.has(way)) banner(way === 'floor' ? 'Floor breach!' : 'Ceiling breach!');
  breached.add(way);
  return z;
}
/** What only the night has: surges and lulls, bosses by the clock, and RAM by the second. */
function runNight(dt: number) {
  const plan = nightPlan(lasted, node);
  if (plan.surge !== surge) {
    surge = plan.surge;
    sendRaiders(Math.floor((NIGHT.turn - NIGHT.lull) / plan.interval));
    banner(`Surge ${surge}`);
    sfx.alarm();
  }
  owed += plan.ram * dt;
  toSpawn = Infinity;
  spawnIn = Math.min(spawnIn, plan.interval * SPREAD[1]); // A lull does not go on into the surge.
  bossIn -= dt;
  if (bossIn <= 0 && !boss) {
    bossIn = NIGHT.boss.every;
    helped = false;
    callBoss(nightBoss(bosses++));
  }
  guards.update(dt);
  if (Math.floor(lasted) !== Math.floor(lasted - dt)) refresh(); // The clock.
}
function runWave(dt: number) {
  if (night) runNight(dt);
  const plan = night ? nightPlan(lasted, node) : wavePlan(wave, gentle, node), { ways, gap } = sneakPlan(level());
  spawnIn -= dt;
  sneakIn -= dt;
  const raids = raiders.includes(sent), sneaks = !raids && ways.length > 0 && sneakIn <= 0;
  const came = toSpawn > 0 && spawnIn <= 0 ? (sneaks ? sneak(plan.speed, ways) : zombies.spawn(plan.speed, raids ? 'saboteur' : kindFor(level()), undefined, null, NODES[node].tough)) : null;
  if (came) {
    sent++;
    bounty.set(came, owed);
    owed = 0;
    if (sneaks) sneakIn = gap * (SPREAD[0] + Math.random() * (SPREAD[1] - SPREAD[0]));
    if (raids && !ionizer.broken) banner('Protect the ionizer!'); // Now, as the words would hide the attack itself.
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
  if (wave >= NODES_FROM) progress.reach(wave + 1); // Not only at the end of the run, which the player may leave. Of the waves before, only finished runs count.
  if (tripped.size === guards.all.length) award('interlock');
  if (wave === SHRINK_FROM && progress.count < nodes.length) award('breakthrough');
  if (wave === SHRINK_FROM && node) award('pq');
  if (wave === AT.dfmWave && node && progress.count <= AT.dfmUpgrades) award('dfm');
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
  if (!night) return;
  if (lasted >= AT.night) award('overtime');
  if (lasted >= AT.longNight) award('graveyard');
}
function gameOver() {
  phase = 'over';
  if (wave === 1 && !night) award('scrapped');
  weapons.cease();
  trigger.endAim();
  swipe = null;
  aimLine.visible = curve.line.visible = false;
  shake = 0.6;
  sfx.over();
  document.body.classList.add('lost');
  ui.overRam.textContent = progress.cheating ? 'Cheating, so nothing was saved' : `+${gb(earned)} of RAM`;
  if (night) endNight();
  else endRun();
  drawMove(ui.overShrink, !night && !couldMove && progress.shrinkable && progress.node === node); // Only after the run that opened the next node; from then on it is with the upgrades.
  refresh();
  void wait(1.8).then(() => { ui.over.hidden = false; });
}
const bonkedText = () => `${kills} ${kills === 1 ? 'zombie' : 'zombies'}`;
function endNight() {
  const seconds = Math.floor(lasted);
  best = scores.bestNight;
  record = seconds > best && !progress.cheating;
  scores.addNight(seconds, kills, node);
  best = Math.max(best, seconds);
  recordForBoard('night', [seconds, kills], node);
  void reportResult('night', ui.overBoard, ui.overInvite, record);
  ui.overText.textContent = `${record ? 'New best time: you' : 'You'} held out for ${clockText(seconds)} and dropped ${bonkedText()}.`;
  if (!progress.cheating) track('night', { seconds, kills, ram: earned, upgrades: progress.count, node }, 'defense');
}
function endRun() {
  best = readNumber(BEST_KEY); // Another tab may have set a better one meanwhile.
  record = score > best && !progress.cheating;
  scores.addRun({ score, wave, kills, ram: earned, upgrades: progress.count, node: node });
  if (record) {
    best = score;
    saveNumber(BEST_KEY, best);
  }
  recordForBoard('defense', [score, wave, kills], node);
  void reportResult('defense', ui.overBoard, ui.overInvite, record);
  ui.overText.textContent = `${record ? 'New best score' : 'Score'}: ${score}. You dropped ${bonkedText()} and fell in wave ${wave}.`;
  if (!progress.cheating) track('run', { wave, score, kills, seconds: Math.round(lasted), upgrades: progress.count, node, again: again ? 1 : 0 }, 'defense');
}

/* ---------- Zombies going down ---------- */
const v3 = new THREE.Vector3();
/** Returns whether it went down. */
/** When the last bonks came, in milliseconds, for Sprint Velocity. */
let bonkTimes: number[] = [];
function hit(z: Zombie, damage: number, cause: Cause, dir?: THREE.Vector2) {
  if (cause === 'litho') sfx.expose();
  const { hatted } = z;
  z.hp -= damage;
  if (z.hp > 0) {
    if (hatted) sfx.clang(); // On its hard hat.
    z.stagger();
    splats.burst(z.position, z.glow, 5);
    if (z.nextStage()) enrage(z);
    return false;
  }
  const { score: factor } = KINDS[z.kind];
  const big = z === boss, head = cause === 'headshot';
  // Those whom a boss has called in come on top of the wave, and bring nothing.
  const ram = big ? BOSS_RAM : night ? bounty.get(z) ?? 0 : paying > 0 ? worth : 0;
  if (!big) paying--;
  splats.burst(z.position, z.glow, big ? 90 : 14, big ? 2 : 1);
  if (big) {
    boss = null;
    bossIn = Math.max(bossIn, NIGHT.boss.rest);
    shake = 1;
    sfx.boom();
    explode(effects, z.position.clone().setY(4), 12);
    banner(`${ui.bossName.textContent} down`);
  }
  // The last zombie of the queue, with a crowd still in front of it.
  if (!big && zombies.walking.length - 1 >= AT.backlog && zombies.walking.every((o) => o === z || o.distance <= z.distance)) award('bl');
  if (z.kind !== 'boss') award(KIND_BADGE[z.kind]);
  const points = Math.round(reward(z.distance) * factor * (head ? HEADSHOT : 1)) * NODES[node].score;
  zombies.drop(z, dir ?? new THREE.Vector2(z.position.x, z.position.z), cause);
  kills++;
  bonked++;
  countBonk();
  const now = performance.now();
  bonkTimes = bonkTimes.filter((t) => now - t <= AT.sprintSeconds * 1000).concat(now);
  if (bonkTimes.length >= AT.sprint) award('sv');
  count('bonked');
  praise(z, cause, big);
  sfx.bonk(night ? (kills % 10) / 10 : bonked / horde);
  ui.bonks.animate([{ transform: 'scale(1.22)', filter: 'brightness(1.8)' }, { transform: 'none', filter: 'none' }], { duration: 320, easing: 'cubic-bezier(0.2, 1.6, 0.4, 1)' });
  score += points;
  earn(ram);
  if (head) sfx.headshot();
  else sfx.down();
  // One shout at a time, or they pile up.
  const words = SHOUTS[cause];
  const shout = big || head || !ui.pops.querySelector('b') ? words[Math.floor(Math.random() * words.length)] : '';
  popUp(ui.pops, v3.copy(z.position).setY(5.4), night ? '+1' : `+${points}`, shout).classList.toggle('headshot', head);
  refresh();
  return true;
}
/** Achievements for dropping this zombie. */
function praise(z: Zombie, cause: Cause, big: boolean) {
  if (big) {
    const { name } = bossPlan(bossWave);
    if (!night) {
      if (bossWave === NIGHT.opens) award('owner');
      if (name === 'Shift Manager') award('manager');
      if (name === 'The Auditor') award('auditor');
    }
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
/** Also heard and shown by the ionizer itself, and next to the progress of the wave. */
function ionizerNews(news: IonizerNews) {
  if (news === 'slowed') sfx.ion();
  else if (phase !== 'wave') return;
  else if (news === 'struck') sfx.clang();
  else if (news === 'broken') {
    sfx.fuse();
    shake = 0.3;
    banner('Ionizer down!');
  }
}
/** An overhead carrier has come down, on everyone who was there. */
function crushed(at: THREE.Vector3) {
  sfx.crash();
  shake = 0.9;
  if (phase === 'over') return;
  for (const z of zombies.walking.filter((o) => o.exposed)) {
    const dir = new THREE.Vector2(z.position.x - at.x, z.position.z - at.z);
    if (dir.length() > CRUSH_R + z.girth - 1) continue;
    if (hit(z, z === boss ? BOSS_HIT.oht : Infinity, 'oht', dir)) award('jit');
  }
}
/** The boss changes hazard and calls in some of the same kind. */
function enrage(z: Zombie) {
  sfx.roar();
  shake = 0.5;
  splats.burst(z.position, z.glow, 40, 1.7);
  const { calls } = bossPlan(bossWave), { ways } = sneakPlan(level()), speed = (night ? nightPlan(lasted, node) : wavePlan(wave, false, node)).speed * 0.8;
  for (let i = 0; i < calls; i++) {
    const side = i % 2 ? 1 : -1;
    if (ways.length && i % 3 === 0) {
      if (sneak(speed, [ways[(i / 3) % ways.length]])) horde++; // Every way in turn.
    } else if (zombies.spawn(speed, kindFor(level()), new THREE.Vector3(side * (4 + (i >> 1) % 2 * 2.5), 0, z.position.z - 4 - (i >> 1) * 2.5), null, NODES[node].tough)) horde++;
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
    aimLine.material.color.set(tosses.carrierAt(swipe) ? 0x5dff9b : 0xffc247);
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
  void tosses.toss(powerOf(speed), THREE.MathUtils.clamp(Math.hypot(dx, dy) / innerHeight / 0.7, 0, 1), headingOf(dx, dy), bendOf([...path, sampleOf(e)]), reachOf(e.clientX, e.clientY), tosses.carrierAt([...path, sampleOf(e)]));
}
ui.raid.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS.ionizer}"/></svg>`;
$('run').addEventListener('click', () => startRun());
ui.nightRun.addEventListener('click', () => startRun(true));
ui.again.addEventListener('click', openTree);
/** The node that the shared picture names. */
const sharedNode = () => (nodesKnown() ? node : undefined);
offerMove(openTree);
const VIEW = { color: '#ffc247', eye: new THREE.Vector3(0, 4.2, 5.5), look: new THREE.Vector3(0, 1.5, -9) };
$('over-share').addEventListener('click', () => void (night ? shareResult({
  ...VIEW, node: sharedNode(), mode: 'Night Shift', label: 'Time survived', value: clockText(lasted), record,
  stats: [['Best time', clockText(best)], ['Zombies bonked', String(kills)]],
}, `I survived the Night Shift in Wafer Games for ${clockText(lasted)} and bonked ${bonkedText()}. Can you beat that?`) : shareResult({
  ...VIEW, node: sharedNode(),
  mode: 'Zombie attack', label: 'Final score', value: String(score), record,
  stats: [['High score', String(best)], ['Reached wave', String(wave)], ['Zombies bonked', String(kills)]],
}, `I scored ${score} and reached wave ${wave} of the zombie attack in Wafer Games. Can you beat that?`)));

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
  ionizer.update(dt, zombies);
  trigger.update();
  splats.update(dt);
  beacons.update(dt, phase === 'over' || boss ? 2 : phase === 'wave' ? 1 : 0);
  weapons.update(dt);
  tosses.update(dt);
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
  tell(hintText(), cell.hovered?.label);
  ui.swipe.hidden = !(wave === 1 && !night && phase === 'wave' && !kills && cell.ready && !swipe);
  const now = night && phase === 'wave' ? nightPlan(lasted) : null;
  ui.bonks.hidden = !(now || horde) || phase === 'over';
  if (now) { // How far the surge has come. A new one starts at the left, without sliding back there.
    const text = now.lull ? 'Lull: load up' : `Surge ${now.surge}`;
    if (ui.bonkText.textContent !== text) ui.bonkText.textContent = text;
    ui.bonkBar.style.transform = `scaleX(${now.into})`;
    ui.bonks.classList.toggle('done', now.lull);
  } else if (!ui.bonks.hidden) {
    const text = `${bonked}/${horde} bonked`;
    if (ui.bonkText.textContent !== text) ui.bonkText.textContent = text;
    ui.bonkBar.style.transform = `scaleX(${bonked / horde})`;
    ui.bonks.classList.toggle('done', bonked >= horde);
  }
  ui.raid.hidden = !ionizer.broken && !ionizer.danger;
  ui.raid.classList.toggle('out', ionizer.broken);
  ui.raid.style.setProperty('--left', String(1 - ionizer.danger));
  lots.draw(phase !== 'tree' && phase !== 'over', cell.has('empty'));
  ui.boss.hidden = !boss || phase !== 'wave';
  if (boss) ui.bossBar.style.transform = `scaleX(${boss.hp / boss.most})`;
  trigger.draw(phase !== 'tree' && phase !== 'over');
}

export const defense: Mode = {
  root, hud: $('hud-defense'), start: enter, stop: () => reset(), update, resize, down, move, up, key, cancel,
  between: () => phase === 'tree' || phase === 'over',
  renew() { if (phase === 'tree') openTree(); }, // After a run, the button to the upgrades does it.
};

/** What is being played, for a report. */
export const runText = () => (night ? `Night Shift, ${clockText(lasted)}, ${kills} bonked` : `wave ${wave}, score ${score}`);

// Lets a script play faster than real time, to check the balance and take screenshots.
if (import.meta.env.DEV) {
  Object.assign(window, {
    game: {
      update, camera, eye: rig.eye, look: rig.look, autoStep, toss: tosses.toss, fire: trigger.fire, startRun, startNight: () => startRun(true), openTree, startWave, lots, robot, weapons, guards, ionizer, oht, zombies, strollers, progress, scores, tree,
      get boss() { return boss; },
      /** Whether the curve of a swipe is shown. */
      get curving() { return curve.line.visible; },
      get stations() { return cell.stations; },
      get state() { return { phase, night, lasted, node, wave, score, earned, kills, bonked, horde, toSpawn, gentle, walking: zombies.walking.length }; },
      set wave(n: number) { wave = n; refresh(); },
      /** Goes on from another moment of the night. */
      set lasted(n: number) { lasted = n; refresh(); },
      set score(n: number) { score = n; refresh(); },
    },
  });
}
