import * as THREE from 'three';
import { AT, award } from './achievements';
import { groundAt } from './aim';
import { sfx } from './audio';
import { ASSIST, BLAST_R, HEADSHOT, LOCK, MASK, RICOCHET, SILICON, TAIKO_HITS } from './balance';
import type { Cell } from './cell';
import { count } from './diagnostics';
import { HALF_WIDTH } from './fab';
import { aimAt, ARC_ROOM, bendOf, curveTo, fitBend, FLAT, stepFlight, veer } from './flight';
import { progress } from './progress';
import type { Sample } from './stage';
import { turn } from './suit';
import { Debris, type Wafer, WAFER_R } from './wafer';
import { explode, type Weapons } from './weapons';
import type { Cause, Zombie, Zombies } from './zombies';

/* The wafers of Zombie attack from the toss to the pieces on the floor: where a toss goes, the flight, and whom it hits. */

type Setup = {
  /** Holds the wafers in the air and the pieces. */
  root: THREE.Group;
  /** Holds the explosions. */
  effects: THREE.Group;
  cell: Cell;
  zombies: Zombies;
  weapons: Weapons;
  /** Returns whether it went down. */
  hit: (z: Zombie, damage: number, cause: Cause, dir?: THREE.Vector2) => boolean;
  /** Whether the run has ended. Wafers still in the air then hit nobody. */
  over: () => boolean;
  /** Shakes the camera. */
  jolt: (strength: number) => void;
};

/** The wafers tossed in one wave. Some may still fly when it is cleared. */
type Tally = { wave: number; tossed: number; flying: number; missed: number; cleared: boolean };
/** struck: everyone this wafer has already hit; dropped: how many of them went down; curve: radians it turns right per unit of ground; bounces: how many times the floor will not break it; locked: tossed with the target lock, so whatever it hits, it hits the head; mark: whose head it flies at now. */
type Flight = { wafer: Wafer; v: THREE.Vector3; struck: Set<Zombie>; dropped: number; tally: Tally | null; curve: number; bounces: number; locked: boolean; mark: Zombie | null };
const MAX_DEBRIS = 5;
/* A TAIKO wafer flies a curve like that of the swipe, which ends where the finger does. */
/** How near and how far away a curve may end, how far to the side it may go, and how far from its end it still finds a zombie. */
const CURVE = { near: 12, far: 90, room: ARC_ROOM, catch: 15 };
export const reachOf = (x: number, y: number) => THREE.MathUtils.clamp(groundAt(x, y)?.length() ?? CURVE.far, CURVE.near, CURVE.far);
const pointAt = (yaw: number, distance: number) => ({ x: Math.sin(yaw) * distance, z: -Math.cos(yaw) * distance });
/** How far a flat throw with full power surely gets, in units; less power gets as much less far. */
export const REACH = 80;

export function makeTosses({ root, effects, cell, zombies, weapons, hit, over, jolt }: Setup) {
  const { robot } = cell;
  /** Whom or what the TAIKO wafer that is being tossed curves to. */
  let bound: Zombie | { x: number; z: number } | null = null;
  /** Whose head the wafer that is being tossed goes for, with the target lock. */
  let marked: Zombie | null = null;
  let flights: Flight[] = [];
  let debris: Debris[] = [];
  /** Whether the wafer that hits now was tossed with the target lock: that takes no skill. */
  let guided = false;
  /** For the achievement of the current wave. */
  let tally: Tally = { wave: 1, tossed: 0, flying: 0, missed: 0, cleared: false };
  /** A wave without a miss counts once its last wafer has landed. */
  function checkYield(t: Tally) {
    if (t.cleared && !t.flying && !t.missed && t.tossed >= AT.yieldTosses && t.wave >= AT.yieldWave) award('yield');
  }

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
  const curving = () => robot.arms[robot.loaded]?.wafer?.kind === 'taiko';
  /** Of those nearly in line, the one closest to the end of the curve, so that a wafer can go around the ones in front. */
  function endOf(yaw: number, reach: number) {
    const off = ASSIST[progress.level('align')], gap = (z: Zombie) => Math.abs(z.distance - reach);
    return zombies.walking
      .filter((z) => z.exposed && gap(z) < CURVE.catch && Math.abs(turn(yaw, Math.atan2(z.position.x, -z.position.z))) < off)
      .sort((a, b) => gap(a) - gap(b))[0];
  }
  /** bend and reach: how much the swipe is bent, and how far away it ends; only for TAIKO wafers. */
  async function toss(power: number, loft: number, aim: number, bend = 0, reach = CURVE.far) {
    if (!cell.ready) return;
    marked = weapons.lock.burst > 0 ? inLine(aim) : null;
    if (marked) {
      await cell.toss(1, loft, Math.atan2(marked.position.x, -marked.position.z), FLAT);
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
    if (over()) return;
    const at = wafer.position;
    if (wafer.kind === 'explosive') {
      sfx.boom();
      jolt(0.5);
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
      if (!f.struck.size) f.tally.missed++;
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
    if (f.locked && !over()) home(f);
    if (f.curve) veer(f.v, f.curve * Math.hypot(f.v.x, f.v.z) * dt);
    stepFlight(p, f.v, dt);
    f.wafer.rotateY(13 * dt);
    const victim = over() ? undefined : zombies.touching(p, f.struck, f.wafer.kind ? 0 : SILICON.wide[progress.level('wafer')]);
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

  return {
    toss,
    /** How much the wafer to be tossed will curve after a swipe like this: 0 for all but TAIKO. */
    bendTo: (path: Sample[], yaw: number, reach: number) => (curving() ? fitBend(bendOf(path), pointAt(yaw, reach), CURVE.room) : 0),
    /** A wafer has just left the gripper. counts: whether a wave is under way, for its achievement. */
    thrown(wafer: Wafer, v: THREE.Vector3, counts: boolean) {
      count(wafer.kind ?? 'silicon');
      const counted = counts ? tally : null;
      if (counted) {
        counted.tossed++;
        counted.flying++;
      }
      const locked = marked;
      marked = null;
      flights.push({ wafer, v, struck: new Set(), dropped: 0, tally: counted, locked: !!locked, mark: locked, curve: locked ? 0 : curveOf(wafer.position, v), bounces: wafer.kind === 'taiko' ? progress.level('taikomask') : wafer.kind ? 0 : progress.level('mask') });
    },
    /** For `hit`, while it runs. */
    get guided() { return guided; },
    newWave(wave: number) {
      tally = { wave, tossed: 0, flying: 0, missed: 0, cleared: false };
    },
    /** The wave is over, though wafers of it may still fly. */
    cleared() {
      tally.cleared = true;
      checkYield(tally);
    },
    update(dt: number) {
      for (let i = 0; i < 4; i++) flights = flights.filter((f) => fly(f, dt / 4));
      for (const d of debris) d.update(dt);
    },
    /** Takes all of them away. */
    clear() {
      for (const f of flights) f.wafer.removeFromParent();
      for (const d of debris) d.dispose();
      flights = [];
      debris = [];
      bound = marked = null;
    },
  };
}
