import { expect, test } from '@playwright/test';
import {
  ASSIST, bestLot, BLAST_R, bossPlan, CHILL, HOIST_PACE, isBossWave, KILL_ALL, kindFor, LASER, LITHO, RAM_YIELD, SERVO_PACE, SPECIAL_LOT, SWERVE,
  TOSS_BOOST, TRACKS, type TrackId, wavePlan, WEB, type WebNode, XRAY,
} from '../../src/balance';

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

  test('every 10th is a boss fight, and bosses get tougher', () => {
    expect(Array.from({ length: 30 }, (_, i) => i + 1).filter(isBossWave)).toEqual([10, 20, 30]);
    for (const n of [10, 20, 30, 40]) {
      expect(bossPlan(n).name).toBeTruthy();
      expect(bossPlan(n + 10).hp).toBeGreaterThan(bossPlan(n).hp);
    }
  });

  test('start with plain walkers, and later bring every hazard', () => {
    const kinds = (wave: number) => new Set(Array.from({ length: 3000 }, () => kindFor(wave)));
    expect([...kinds(1)]).toEqual(['walker']);
    expect([...kinds(20)].sort()).toEqual(['frozen', 'plasma', 'radiated', 'shocked', 'toxic', 'walker']);
  });
});

test.describe('the best FOUP', () => {
  const none = { silicon: 0, explosive: 0, ricochet: 0, sic: 0, taiko: 0 };
  const first = { explosive: 1, ricochet: 1, sic: 1 };
  /** The start of a wave. */
  const start = (wave: number) => ({ wave, hp: [], toSpawn: wavePlan(wave).count, boss: isBossWave(wave) ? bossPlan(wave).hp : 0 });

  test('is silicon when nothing special is in stock', () => {
    for (let n = 1; n <= 10; n++) expect(bestLot(start(n), none, {}, 0)).toBe('silicon');
  });

  test('is silicon for the last few, and when enough wafers are loaded for them', () => {
    expect(bestLot({ wave: 8, hp: [1, 1, 1], toSpawn: 0, boss: 0 }, none, first, 0)).toBe('silicon');
    const some = { wave: 8, hp: Array(12).fill(1), toSpawn: 0, boss: 0 };
    expect(bestLot(some, none, first, 0)).not.toBe('silicon');
    expect(bestLot(some, { ...none, silicon: 8 }, first, 0)).toBe('silicon');
  });

  test('is silicon carbide for a boss', () => {
    expect(bestLot(start(10), none, first, 0)).toBe('sic');
  });

  test('is AlTiC for a thin crowd, and explosive for a dense one with a big blast', () => {
    expect(bestLot(start(5), none, first, 0)).toBe('ricochet');
    expect(bestLot(start(9), none, { explosive: 3, ricochet: 2, sic: 2 }, 2)).toBe('explosive');
  });

  test('can be TAIKO, when tough ones are among the rest and nothing better is in stock', () => {
    expect(bestLot(start(8), none, { taiko: 1 }, 0)).toBe('taiko');
    expect(bestLot(start(8), none, { ...first, taiko: 1 }, 0)).not.toBe('taiko');
    expect(bestLot(start(8), { ...none, explosive: 3, ricochet: 4, sic: 3 }, { ...first, taiko: 1 }, 0)).toBe('taiko');
  });

  test('changes with what is loaded already', () => {
    const best = bestLot(start(8), none, first, 0);
    expect(best).not.toBe('silicon');
    expect(bestLot(start(8), { ...none, [best]: 6 }, first, 0)).not.toBe(best);
  });
});
