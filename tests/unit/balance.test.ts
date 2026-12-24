import { expect, test } from '@playwright/test';
import {
  ASSIST, BLAST_R, BOSSES, bossPlan, CHILL, ENTRY, GUARDS, HOIST_PACE, IONIZER, isBossWave, KILL_ALL, kindFor, LASER, LITHO, RAM_YIELD, SERVO_PACE, sneakPlan, SPECIAL_LOT, SWERVE,
  TOSS_BOOST, TRACKS, type TrackId, wavePlan, WEB, type WebNode, XRAY,
} from '../../src/balance';
import { BADGES } from '../../src/badges';

const nodes: WebNode[] = [];
/** Ids of everything that must be bought before a node. */
const before = new Map<string, string[]>();
(function collect(n: WebNode, path: string[]) {
  nodes.push(n);
  before.set(n.id, path);
  for (const c of n.next) collect(c, [...path, n.id]);
})(WEB, []);

test.describe('upgrade web', () => {
  test('every node has three nodes after it or none', () => {
    for (const n of nodes) expect([0, 3], n.id).toContain(n.next.length);
  });

  test('has one node for every level of every track', () => {
    const wanted = Object.entries(TRACKS).flatMap(([track, { gives }]) => gives.map((_, i) => `${track}${i + 1}`));
    expect(nodes.map((n) => n.id).sort()).toEqual(wanted.sort());
  });

  test('can be started with the RAM of a short first run', () => {
    expect(WEB.price).toBeLessThanOrEqual(8);
    for (const n of nodes) expect(n.price, n.id).toBeGreaterThan(0);
  });

  test('a special wafer or weapon comes before its own improvements', () => {
    const anywhere: TrackId[] = ['port', 'hoist', 'auto', 'servo', 'toss', 'align', 'yield', 'blast'];
    expect(before.get('taikomask1')).toContain('taiko1');
    for (const n of nodes) {
      if (!anywhere.includes(n.track) && n.id !== `${n.track}1`) expect(before.get(n.id), n.id).toContain(`${n.track}1`);
      if (n.track === 'blast') expect(before.get(n.id), n.id).toContain('explosive1');
    }
  });

  test('every level has a value in the tables', () => {
    const tables: Partial<Record<TrackId, number[][]>> = {
      hoist: [HOIST_PACE], servo: [SERVO_PACE], toss: [TOSS_BOOST], align: [ASSIST, SWERVE], yield: [RAM_YIELD], blast: [BLAST_R],
      explosive: [SPECIAL_LOT.explosive], ricochet: [SPECIAL_LOT.ricochet], sic: [SPECIAL_LOT.sic], taiko: [SPECIAL_LOT.taiko],
      laser: [LASER.reload], xray: [XRAY.reload, XRAY.halfAngle], litho: [LITHO.reload, LITHO.each, LITHO.most],
      cryo: [CHILL.time, CHILL.reload], killall: [KILL_ALL.reload],
    };
    for (const [track, lists] of Object.entries(tables)) {
      for (const list of lists) expect(list.length, track).toBe(TRACKS[track as TrackId].gives.length + 1);
    }
  });

  test('is described in one short line, without saying where an upgrade counts', () => {
    for (const [track, { about = '', gives }] of Object.entries(TRACKS)) {
      expect(`${about} ${gives[0]}`.trim().length, track).toBeLessThanOrEqual(50);
      expect(`${about} ${gives.join(' ')}`, track).not.toMatch(/mode|olympics|practice|zombie attack/i);
    }
  });

  // Players have these saved. An id that disappears takes away an upgrade they paid for, so this list may only grow.
  test('keeps the ids that players have saved', () => {
    const saved = `servo1 port1 toss1 curtain1 bar1 mat1 hoist1 hoist2 auto1 port3 auto2 hoist3 port2 servo2 toss2 arm1 toss3 servo4 yield2 servo3
      explosive1 blast1 ricochet1 ricochet2 sic1 sic2 cryo1 yield3 cryo2 blast2 explosive3 explosive2 yield1
      laser1 laser2 xray1 xray2 litho1 laser3 litho2 killall1 servo5 toss4 xray3 align2 align1 ionizer1 align3 hoist4 taiko1 taiko2 taikomask1 servo6 mask1 hoist5`.split(/\s+/);
    expect(nodes.map((n) => n.id)).toEqual(expect.arrayContaining(saved));
  });
});

test.describe('waves', () => {
  test('get harder', () => {
    let last = wavePlan(1);
    expect(last.count).toBeGreaterThan(0);
    for (let n = 2; n <= 60; n++) {
      const plan = wavePlan(n);
      expect(plan.speed, `speed of wave ${n}`).toBeGreaterThan(last.speed);
      expect(plan.interval, `interval of wave ${n}`).toBeGreaterThan(0);
      if (isBossWave(n)) continue; // A smaller crowd comes with a boss.
      expect(plan.count, `size of wave ${n}`).toBeGreaterThan(last.count);
      expect(plan.interval, `interval of wave ${n}`).toBeLessThanOrEqual(last.interval);
      last = plan;
    }
  });

  test('every 10th is a boss fight, every 5th from wave 20 on, and bosses get tougher', () => {
    expect(Array.from({ length: 45 }, (_, i) => i + 1).filter(isBossWave)).toEqual([10, 20, 25, 30, 35, 40, 45]);
    for (const n of [10, 20, 30, 40]) {
      expect(bossPlan(n).name).toBeTruthy();
      expect(bossPlan(n + 10).hp).toBeGreaterThan(bossPlan(n).hp);
    }
  });

  test('bosses come by rank, and start over after the last', () => {
    expect([10, 20, 25, 30, 35, 40, 45].map((n) => bossPlan(n).name)).toEqual([...BOSSES, BOSSES[0]]);
    // The achievements name the wave of these two.
    expect(BADGES.find((b) => b.id === 'manager')!.how).toBe(`Beat the ${bossPlan(20).name} in wave 20`);
    expect(BADGES.find((b) => b.id === 'auditor')!.how).toBe(`Beat ${bossPlan(40).name} in wave 40`);
  });

  test('the floor opens in wave 25 and the ceiling in wave 35, behind the ionizer and before the safety devices', () => {
    expect([24, 25, 34, 35].map((n) => sneakPlan(n).ways)).toEqual([[], ['floor'], ['floor'], ['floor', 'ceiling']]);
    expect(sneakPlan(35).gap).toBeLessThan(sneakPlan(25).gap);
    expect(sneakPlan(100).gap).toBeGreaterThan(2);
    for (const { from, to } of Object.values(ENTRY)) {
      expect(from).toBeGreaterThan(IONIZER.line);
      expect(to).toBeGreaterThan(from);
      expect(to).toBeLessThan(GUARDS.curtain.line);
    }
  });

  test('late waves do not go on for ever', () => {
    for (let n = 30; n <= 100; n++) expect(wavePlan(n).count * wavePlan(n).interval, `seconds of wave ${n}`).toBeLessThan(150);
  });

  test('start with plain walkers, and later bring every hazard', () => {
    const kinds = (wave: number) => new Set(Array.from({ length: 3000 }, () => kindFor(wave)));
    expect([...kinds(1)]).toEqual(['walker']);
    expect([...kinds(20)].sort()).toEqual(['frozen', 'plasma', 'radiated', 'shocked', 'toxic', 'walker']);
  });
});
