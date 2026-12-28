import { expect, test } from '@playwright/test';
import {
  ASSIST, BLAST_R, BOSSES, bossPlan, CHILL, EMO, ENTRY, GENTLE, GUARDS, HOIST_PACE, IONIZER, isBossWave, kindFor, LASER, LITHO, LOCK, NIGHT, nightBoss, nightPlan, NODES, NODES_FROM, priceOf, RAID, raidPlan, RAM_YIELD, SERVO_PACE, SILICON, sneakPlan, SPECIAL_LOT, STOCK, STOCK_IDS, SWERVE,
  TOSS_BOOST, TRACKS, type TrackId, wavePlan, waveRam, WEB, type WebNode, XRAY,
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
  test('the levels of every track come one after the other', () => {
    for (const n of nodes) {
      const level = Number(n.id.slice(n.track.length));
      if (level > 1) expect(before.get(n.id), n.id).toContain(`${n.track}${level - 1}`);
    }
  });

  test('every wafer and ability comes before its quota and its reload', () => {
    for (const [track, first] of Object.entries({ xquota: 'explosive1', aquota: 'ricochet1', squota: 'sic1', tquota: 'taiko1', power: 'laser1', vacuum: 'xray1', cda: 'cryo1', spot: 'xray1', stage: 'litho1', standby: 'emo1', relock: 'lock1' })) {
      expect(before.get(`${track}1`), track).toContain(first);
    }
  });

  test('has one node for every level of every track', () => {
    const wanted = Object.entries(TRACKS).flatMap(([track, { gives }]) => gives.map((_, i) => `${track}${i + 1}`));
    expect(nodes.map((n) => n.id).sort()).toEqual(wanted.sort());
  });

  test('can be started with the RAM of a short first run', () => {
    expect(WEB.price).toBeLessThanOrEqual(8);
    for (const n of nodes) expect(n.price, n.id).toBeGreaterThan(0);
  });

  test('silicon grows and gets its pattern first, before the special wafers', () => {
    expect(before.get('explosive1')).toEqual(['servo1', 'wafer1']);
  });

  test('the masks come after their wafers, and the bigger blast after the one that explodes', () => {
    expect(before.get('taikomask1')).toContain('taiko1');
    expect(before.get('taiko1')).toContain('mask1');
    expect(before.get('blast1')).toContain('explosive1');
  });

  test('every level has a value in the tables', () => {
    const tables: Partial<Record<TrackId, number[][]>> = {
      hoist: [HOIST_PACE], servo: [SERVO_PACE], toss: [TOSS_BOOST], align: [ASSIST, SWERVE], yield: [RAM_YIELD], blast: [BLAST_R], wafer: [SILICON.size, SILICON.wide, SILICON.aim],
      explosive: [SPECIAL_LOT.explosive], ricochet: [SPECIAL_LOT.ricochet], sic: [SPECIAL_LOT.sic], taiko: [SPECIAL_LOT.taiko],
      laser: [LASER.reload], xray: [XRAY.reload, XRAY.half], litho: [LITHO.each, LITHO.most],
      cryo: [CHILL.time, CHILL.reload], emo: [EMO.time], lock: [LOCK.time],
      spot: [XRAY.boss], stage: [LITHO.waves], standby: [EMO.waves], relock: [LOCK.waves],
      ...Object.fromEntries(STOCK_IDS.map((id) => [STOCK[id].quota, [STOCK[id].most]])),
    };
    for (const [track, lists] of Object.entries(tables)) {
      for (const list of lists) expect(list.length, track).toBe(TRACKS[track as TrackId].gives.length + 1);
    }
  });

  test('a track with titles has one for every level, all different', () => {
    for (const [track, { gives, titles }] of Object.entries(TRACKS)) if (titles) expect(new Set(titles).size, track).toBe(gives.length);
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

test.describe('night', () => {
  test('gets harder without end, and brings more RAM the longer it goes on', () => {
    let last = nightPlan(0);
    for (let surge = 2; surge <= 90; surge++) {
      const plan = nightPlan((surge - 1) * NIGHT.turn);
      expect(plan.surge).toBe(surge);
      expect(plan.interval).toBeLessThan(last.interval);
      expect(plan.speed).toBeGreaterThan(last.speed);
      expect(plan.ram).toBeGreaterThan(last.ram);
      expect(plan.level).toBeGreaterThanOrEqual(last.level);
      last = plan;
    }
    // Restarting is not the way to earn: ten nights of a minute bring about half of one of ten minutes.
    const ram = (seconds: number) => Array.from({ length: seconds }, (_, t) => nightPlan(t).ram).reduce((a, b) => a + b, 0);
    expect(ram(60) * 10).toBeLessThan(ram(600) / 1.9);
  });
  test('each surge ends in a lull, in which fewer come', () => {
    for (const surge of [0, 5, 12]) {
      const at = surge * NIGHT.turn, end = at + NIGHT.turn - NIGHT.lull;
      expect([nightPlan(at).lull, nightPlan(end - 1).lull, nightPlan(end).lull, nightPlan(at + NIGHT.turn - 1).lull]).toEqual([false, false, true, true]);
      expect(nightPlan(end).interval).toBeGreaterThan(nightPlan(end - 1).interval * 2);
    }
  });
  test('the bosses come by rank, each at the start of a lull', () => {
    expect([0, 1, 2, 3].map(nightBoss)).toEqual([10, 20, 25, 30]);
    for (let n = 0; n < 20; n++) {
      expect(isBossWave(nightBoss(n))).toBe(true);
      expect(nightPlan(NIGHT.boss.first + n * NIGHT.boss.every).lull).toBe(true);
    }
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

  test('are easier at first for new players, and never harder', () => {
    for (let n = 1; n <= 12; n++) {
      const plan = wavePlan(n), easy = wavePlan(n, true);
      if (n > GENTLE.crowd.length) expect(easy).toEqual(plan);
      else {
        expect(easy.count).toBeGreaterThan(2);
        expect(easy.count).toBeLessThan(plan.count);
        expect(easy.speed).toBeLessThan(plan.speed);
        expect(easy.interval).toBeGreaterThan(plan.interval);
      }
      if (n > 1 && !isBossWave(n)) expect(easy.count).toBeGreaterThanOrEqual(wavePlan(n - 1, true).count);
    }
  });

  test('bring RAM that stops growing after wave 10, so no run can pay for everything', () => {
    for (let n = 2; n <= 10; n++) expect(waveRam(n)).toBeGreaterThan(waveRam(n - 1));
    for (let n = 11; n <= 60; n++) expect(waveRam(n)).toBe(waveRam(10));
    const all = nodes.reduce((sum, n) => sum + n.price, 0);
    expect(Array.from({ length: 30 }, (_, i) => waveRam(i + 1)).reduce((a, b) => a + b, 0)).toBeLessThan(all / 4);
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

  test('saboteurs come from wave 15 on, a few per wave, and only for those who own the ionizer', () => {
    for (let n = 1; n <= 100; n++) {
      const { count } = wavePlan(n), raiders = raidPlan(n, count, true);
      expect(raidPlan(n, count, false), `wave ${n} without the ionizer`).toEqual([]);
      if (n < 15) expect(raiders, `wave ${n}`).toEqual([]);
      else {
        expect(raiders.length, `wave ${n}`).toBeGreaterThanOrEqual(2);
        expect(raiders.length, `wave ${n}`).toBeLessThanOrEqual(4);
        expect(new Set(raiders).size).toBe(raiders.length);
        for (const i of raiders) expect(i).toBeLessThan(count); // Each takes the place of another.
      }
    }
    expect(raidPlan(45, 40, true).length).toBeGreaterThan(raidPlan(15, 40, true).length);
    expect(RAID.time).toBeGreaterThanOrEqual(5); // Time to load and toss a wafer.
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

test.describe('nodes', () => {
  /** The plans as they were before there were nodes, unchanged. */
  const before = {
    wave(n: number, gentle: boolean) {
      const more = Math.max(0, n - 8), m = n - more, boss = isBossWave(n), ease = (by: number[]) => (gentle ? by[n - 1] ?? 1 : 1);
      return {
        count: Math.floor((3 + 2 * m + Math.floor(m * m * 0.2) + more) * (boss ? 0.4 : 1) * ease([0.6, 0.6, 0.6, 0.75, 0.9])),
        interval: 3 * 0.86 ** (m - 1) * (boss ? 2.5 : 1) * ease([1.8, 1.8, 1.7, 1.4, 1.1]),
        speed: 1.2 * (4.5 + 0.17 * (m - 1) + 0.02 * more) * ease([0.7, 0.7, 0.75, 0.85, 0.95]),
      };
    },
    bossSpeed(n: number) { const might = n / 10, first = Math.min(might, 3); return 1.2 * (3.1 + 0.5 * first + 0.2 * (might - first)); },
    night(t: number) {
      const minutes = t / 60, lull = t % 40 >= 30;
      return { surge: Math.floor(t / 40) + 1, lull, into: (t % 40) / 40, level: Math.floor(8 + 5 * minutes), interval: (lull ? 3 : 1) / (0.42 + 0.14 * minutes + 0.018 * minutes ** 2), speed: 1.2 * (5 + 0.2 * minutes), ram: 1.5 + 0.35 * minutes };
    },
  };

  test('the first one is exactly the game without nodes', () => {
    expect(NODES[0]).toEqual({ name: '28 nm', count: 1, speed: 1, tough: 0, price: 1, score: 1 });
    for (let n = 1; n <= 100; n++) {
      for (const gentle of [false, true]) for (const plan of [wavePlan(n, gentle), wavePlan(n, gentle, 0)]) expect(plan, `wave ${n}`).toEqual(before.wave(n, gentle));
      if (isBossWave(n)) for (const plan of [bossPlan(n), bossPlan(n, 0)]) expect(plan.speed, `boss of wave ${n}`).toBe(before.bossSpeed(n));
    }
    for (let t = 0; t <= 3600; t += 7) for (const plan of [nightPlan(t), nightPlan(t, 0)]) expect(plan, `second ${t}`).toEqual(before.night(t));
    for (const { price } of [...nodes, ...Object.values(STOCK)]) expect(priceOf(price, 0)).toBe(price);
  });

  test('each is harder and dearer than the one before, and scores more', () => {
    for (let node = 1; node < NODES.length; node++) {
      const [last, now] = [NODES[node - 1], NODES[node]];
      for (const what of ['count', 'speed', 'tough', 'price', 'score'] as const) expect(now[what], `${what} on ${now.name}`).toBeGreaterThan(last[what]);
      for (let n = 1; n <= 60; n++) for (const gentle of [false, true]) {
        const [a, b] = [wavePlan(n, gentle, node - 1), wavePlan(n, gentle, node)];
        expect(b.count).toBeGreaterThanOrEqual(a.count);
        expect(b.speed).toBeGreaterThan(a.speed);
        expect(b.interval).toBe(a.interval);
      }
      for (const n of [10, 20, 30, 40]) {
        expect(bossPlan(n, node).speed).toBeGreaterThan(bossPlan(n, node - 1).speed);
        expect({ ...bossPlan(n, node), speed: 0 }).toEqual({ ...bossPlan(n), speed: 0 });
      }
      for (const t of [0, 35, 600]) {
        const [a, b] = [nightPlan(t, node - 1), nightPlan(t, node)];
        expect(a.interval / b.interval).toBeCloseTo(now.count / last.count);
        expect(b.speed).toBeGreaterThan(a.speed);
        expect({ ...b, interval: 0, speed: 0 }).toEqual({ ...a, interval: 0, speed: 0 });
      }
      for (const { id, price } of nodes) expect(priceOf(price, node), id).toBeGreaterThan(priceOf(price, node - 1));
    }
    expect([wavePlan(20, false, 1).count, wavePlan(29, false, 1).count, priceOf(24, 1), priceOf(1536, 1)]).toEqual([18, 57, 30, 1920]);
  });

  test('a first run on any of them pays for the first upgrade, and they are named after a boss fight', () => {
    for (const [node] of NODES.entries()) expect(priceOf(WEB.price, node)).toBeLessThanOrEqual(waveRam(1));
    expect(isBossWave(NODES_FROM)).toBe(true);
  });
});
