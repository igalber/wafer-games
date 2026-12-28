import type { Page } from '@playwright/test';
import { WEB, type WebNode } from '../../src/balance';
import { expect, loaded, open, pass, play, state, test } from './game';

test('a run ends when a zombie arrives, and its RAM buys an upgrade that is kept', { tag: '@critical' }, async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  await expect(page.locator('#tree')).toBeHidden(); // Nothing to buy yet.
  expect((await state(page)).phase).toBe('ready');

  await play(page, 'game', '#over', 900);
  await expect(page.locator('#over')).toBeVisible();
  const end = await state(page);
  expect(end.phase).toBe('over');
  expect(end.kills).toBeGreaterThan(0);
  expect(end.score).toBeGreaterThan(0);
  expect(end.earned).toBeGreaterThanOrEqual(8); // Enough for the first node.

  await page.click('#again');
  await expect(page.locator('#tree')).toBeVisible();
  const banked = await page.evaluate(() => (window as any).game.progress.ram);
  expect(banked).toBe(end.earned);
  await page.click('#buy');
  await page.reload();
  await loaded(page);
  const kept = await page.evaluate(() => {
    const { progress } = (window as any).game;
    return { ram: progress.ram, count: progress.count, servo: progress.level('servo') };
  });
  expect(kept).toEqual({ ram: end.earned - 8, count: 1, servo: 1 });
});

test('the upgrades come first as soon as any RAM has been earned', async ({ page }) => {
  await open(page, { ram: 1, owned: [] });
  await page.click('#play-defense');
  await expect(page.locator('#tree')).toBeVisible();
  expect((await state(page)).phase).toBe('tree');
  await page.click('#run');
  await expect(page.locator('#tree')).toBeHidden();
  expect((await state(page)).phase).toBe('ready');
});

test('zombies wait for the first wafer', async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  await pass(page, 'game', 60);
  expect(await state(page)).toMatchObject({ phase: 'ready', walking: 0 });
});

const all = (n: WebNode): string[] => [n.id, ...n.next.flatMap(all)];

test('with every upgrade, each weapon works and the boss can be beaten', async ({ page }) => {
  await open(page, { ram: 0, owned: all(WEB) });
  await page.click('#play-defense');
  await page.click('#run');
  const result = await page.evaluate(async () => {
    const g = (window as any).game;
    const pass = async (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 30) {
        g.update(1 / 30);
        for (let k = 0; k < 8; k++) await null;
      }
    };
    const kills: Record<string, number> = {};
    const setup = { ports: g.stations.length, dual: g.robot.dual };
    for (const weapon of ['laser', 'xray', 'litho', 'killall']) {
      g.startRun();
      g.wave = 9;
      g.startWave();
      await pass(6);
      g.fire(weapon);
      if (weapon === 'laser' || weapon === 'xray') g.autoStep(); // Fires what is being aimed.
      await pass(1.5);
      kills[weapon] = g.state.kills;
    }
    // The chill slows those who are there, without killing.
    g.startRun();
    g.wave = 9;
    g.startWave();
    await pass(4);
    const z = g.zombies.walking[0];
    const walked = async () => { const from = z.distance; await pass(1); return from - z.distance; };
    const normal = await walked();
    g.fire('cryo');
    const chilled = await walked();

    g.startRun();
    g.wave = 10;
    g.startWave();
    const boss = !!g.boss;
    await pass(3);
    g.fire('killall');
    await pass(2);
    return { ...setup, kills, normal, chilled, boss, beaten: !g.boss, phase: g.state.phase };
  });
  expect(result).toMatchObject({ ports: 4, dual: true, boss: true, beaten: true, phase: 'wave' });
  expect(result.kills.laser).toBeGreaterThanOrEqual(3);
  for (const weapon of ['xray', 'litho', 'killall']) expect(result.kills[weapon], weapon).toBeGreaterThan(0);
  expect(result.chilled).toBeLessThan(result.normal * 0.6);
});

test('on a later node some zombies take one more hit, and on the first one none does', async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  const health = await page.evaluate(() => {
    const { zombies, eye } = (window as any).game;
    const seen = (kind: string, tough?: number) => {
      zombies.clear();
      for (let i = 0; i < 60; i++) zombies.spawn(0, kind, eye.clone().set(0, 0, -20 - i), null, tough);
      return zombies.walking.map((z: any) => z.hp) as number[];
    };
    return { plain: seen('walker'), all: seen('frozen', 1), some: seen('walker', 0.15) };
  });
  expect(new Set(health.plain)).toEqual(new Set([1]));
  expect(new Set(health.all)).toEqual(new Set([3]));
  expect(health.some.filter((hp) => hp === 2).length).toBeGreaterThan(2);
  expect(health.some.filter((hp) => hp === 2).length).toBeLessThan(20);
});

test('whoever takes one more hit wears a hard hat, until that hit', async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  const hats = await page.evaluate(() => {
    const { zombies, weapons, eye } = (window as any).game;
    return ['walker', 'frozen', 'saboteur'].map((kind) => {
      zombies.clear();
      zombies.spawn(0, kind, eye.clone().set(0, 0, -20), null, 1);
      const [z] = zombies.walking, drawn = () => {
        zombies.update(1 / 30);
        return zombies.worn.reduce((n: number, w: any) => n + w.batch.m.count, 0) as number;
      };
      const before = [z.hatted, drawn()];
      weapons.hit(z, 1, 'laser');
      return [before[0], z.hatted, before[1] - drawn(), zombies.walking.length];
    });
  });
  // Under the hat a plain one has one of its extras; the others lose a piece.
  expect(hats).toEqual([[true, false, 0, 1], [true, false, 1, 1], [true, false, 1, 1]]);
});

test('zombies differ, and the hazard colours the suit but not the skin and teeth', async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  const seen = await page.evaluate(() => {
    const { zombies, eye } = (window as any).game;
    const look = (kind: string) => {
      zombies.clear();
      for (let i = 0; i < 40; i++) zombies.spawn(0, kind, eye.clone().set(0, 0, -20 - i));
      zombies.update(1 / 30);
      const drawn = zombies.worn.map((w: any) => w.batch.m.count);
      const [head] = zombies.walking, dyes = zombies.parts[1].dyes;
      return {
        faces: new Set(zombies.walking.map((z: any) => z.face)).size,
        extras: new Set(zombies.walking.map((z: any) => z.extra)).size,
        worn: drawn.reduce((a: number, b: number) => a + b, 0) / zombies.walking.length,
        dyed: [...dyes.dyeSuit.array.slice(0, 3)].every((v, i) => Math.abs(v - head.suit.toArray()[i]) < 1e-4)
          && [...dyes.dyeSkin.array.slice(0, 3)].every((v, i) => Math.abs(v - head.skin.toArray()[i]) < 1e-4),
        // Whole-body tint: none, unless something happens to it.
        tint: [...zombies.parts[1].m.instanceColor.array.slice(0, 3)],
      };
    };
    const seen = { walker: look('walker'), plasma: look('plasma') };
    // What each vertex of the head takes: one dye at most, and some (teeth, mouth) none.
    const d = zombies.parts[1].m.geometry.attributes.dyes, sums = new Set<number>();
    for (let i = 0; i < d.count; i++) sums.add(d.getX(i) + d.getY(i) + d.getZ(i));
    zombies.clear();
    return { ...seen, sums: [...sums].sort() };
  });
  // Eyes and lids, and one extra for the plain ones or two pieces of gear for plasma.
  expect(seen.walker).toEqual({ faces: 3, extras: 4, worn: 3, dyed: true, tint: [1, 1, 1] });
  expect(seen.plasma).toMatchObject({ faces: 3, worn: 4, dyed: true, tint: [1, 1, 1] });
  expect(seen.sums).toEqual([0, 1]);
});

test('the body stays on the legs while walking and after falling', async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  const off = await page.evaluate(() => {
    const { zombies, eye } = (window as any).game;
    zombies.clear();
    zombies.spawn(4, 'walker', eye.clone().set(0, 0, -60));
    const [z] = zombies.walking;
    let most = 0;
    const watch = (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 30) {
        zombies.update(1 / 30);
        const [left, right] = z.legs.map((l: any) => l.getWorldPosition(eye.clone()));
        // Where the torso has its hips, against the middle between the legs.
        most = Math.max(most, z.torso.localToWorld(eye.clone().set(0, z.legs[0].position.y, 0)).distanceTo(left.add(right).multiplyScalar(0.5)));
      }
    };
    watch(3);
    zombies.drop(z, z.push.clone().set(0, -1), 'wafer');
    watch(2);
    zombies.clear();
    return most;
  });
  expect(off).toBeLessThan(0.01);
});

test('a wafer to the head scores double, says so, and earns its achievement', async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  /** Tosses at a zombie 12 m away that stands still. */
  const toss = (loft: number) => page.evaluate(async (loft) => {
    const g = (window as any).game;
    const until = async (done: () => boolean) => {
      for (let t = 0; t < 30 && !done(); t += 1 / 30) {
        g.update(1 / 30);
        for (let k = 0; k < 8; k++) await null;
      }
    };
    for (let i = 0; i < 40 && g.robot.loaded < 0; i++) {
      g.autoStep();
      let n = 0;
      await until(() => ++n > 15);
    }
    let n = 0;
    await until(() => g.state.phase === 'wave' && ++n > 30); // The arm needs a moment to come back.
    g.zombies.clear();
    g.zombies.spawn(0, 'walker', g.eye.clone().set(0, 0, -60));
    document.querySelector('#pops')!.replaceChildren();
    const { score, earned, kills } = g.state;
    void g.toss(1, loft, 0);
    await until(() => g.state.kills > kills);
    const pop = document.querySelector('#pops i')!;
    return { score: g.state.score - score, ram: g.state.earned - earned, text: pop.textContent, marked: pop.classList.contains('headshot') };
  }, loft);
  const badges = () => page.evaluate(() => JSON.parse(localStorage.getItem('wafer-games.achievements-2') ?? '{}').done as string[]);
  const body = await toss(0.5);
  expect(await badges()).not.toContain('headshot');
  const head = await toss(1);
  expect(await badges()).toContain('headshot');
  expect(body).toMatchObject({ score: 22, ram: 9, marked: false });
  expect(body.text).not.toContain('HEADSHOT');
  expect(head).toEqual({ score: 44, ram: 9, text: 'HEADSHOT!+44', marked: true });
});

test('those who come through the floor or the ceiling cannot be hit before they show, and the ionizer never slows them', async ({ page }) => {
  await open(page, { ram: 0, owned: [] });
  await page.click('#play-defense');
  const seen = await page.evaluate(() => {
    const { zombies, ionizer, eye } = (window as any).game;
    ionizer.reset(true);
    const watch = (way: string | null) => {
      zombies.clear();
      zombies.spawn(5, 'walker', way ? undefined : eye.clone().set(0, 0, -36), way);
      const [z] = zombies.walking, start = z.position.z;
      const at = eye.clone().set(z.position.x, 2, z.position.z);
      const hidden = !zombies.touching(at, new Set());
      let highest = -99, lowest = 99, waited = 0;
      for (let t = 0; t < 3; t += 1 / 30) {
        zombies.update(1 / 30);
        ionizer.update(1 / 30, zombies);
        if (z.entering) waited = t;
        highest = Math.max(highest, z.position.y);
        lowest = Math.min(lowest, z.position.y);
      }
      at.set(z.position.x, 2, z.position.z);
      return { hidden, hit: zombies.touching(at, new Set()) === z, ionized: z.ionized, waited, highest, lowest, feet: z.position.y, came: z.position.z - start, tall: z.root.scale.y };
    };
    const seen = { plain: watch(null), floor: watch('floor'), ceiling: watch('ceiling') };
    zombies.clear();
    return seen;
  });
  expect(seen.plain).toMatchObject({ hidden: false, hit: true, ionized: true, waited: 0 });
  for (const one of [seen.floor, seen.ceiling]) {
    expect(one).toMatchObject({ hidden: true, hit: true, ionized: false });
    expect(one.waited).toBeGreaterThan(1); // Time to notice them.
    expect(one.came).toBeGreaterThan(2);
    expect(one.feet).toBeLessThan(0.5);
    expect(one.tall).toBeGreaterThan(0.85); // Not left squashed.
  }
  expect(seen.floor.lowest).toBeLessThan(-3);
  expect(seen.ceiling.highest).toBeGreaterThan(9);
});

test('some come through the floor from wave 25 on and the ceiling from wave 35 on, also those whom a boss calls in', async ({ page }) => {
  await open(page, { ram: 0, owned: [] });
  await page.click('#play-defense');
  const seen = await page.evaluate(async () => {
    const g = (window as any).game;
    /** The ways taken in this wave, with everybody gone as soon as they walk. */
    const ways = async (wave: number, seconds: number) => {
      g.startRun();
      g.wave = wave;
      g.startWave();
      const seen = new Set<string>();
      for (let t = 0; t < seconds; t += 1 / 30) {
        g.update(1 / 30);
        for (const z of g.zombies.walking) if (z.way) seen.add(z.way);
        g.zombies.walking = g.zombies.walking.filter((z: any) => z.entering);
        for (let k = 0; k < 8; k++) await null;
      }
      return [...seen].sort();
    };
    const early = await ways(24, 15), floor = await ways(26, 25), both = await ways(36, 65);
    // Only what the boss calls in: its wave's own have all come.
    const called: Record<string, string[]> = {};
    for (const wave of [20, 25, 30, 35, 40]) {
      g.startRun();
      g.wave = wave;
      g.startWave();
      g.zombies.walking = [g.boss];
      const name = document.querySelector('#boss-name')!.textContent!, { horde } = g.state;
      g.weapons.hit(g.boss, g.boss.hp / 2, 'laser');
      called[name] = [...new Set<string>(g.zombies.walking.map((z: any) => z.way).filter(Boolean))].sort();
      if (g.state.horde - horde !== g.zombies.walking.length - 1) called[name].push('not counted');
    }
    g.openTree();
    return { early, floor, both, called };
  });
  expect(seen.early).toEqual([]);
  expect(seen.floor).toEqual(['floor']);
  expect(seen.both).toEqual(['ceiling', 'floor']);
  expect(seen.called).toEqual({ 'Shift Manager': [], 'Line Manager': ['floor'], 'Fab Manager': ['floor'], 'Fab Director': ['ceiling', 'floor'], 'The Auditor': ['ceiling', 'floor'] });
});

/** Opens Zombie attack with every upgrade, paused, with helpers in `window.lab`: `wave` begins a wave with these zombies 8 m away that stand still, `pass` lets time pass. */
async function lab(page: Page, stock = {}) {
  await open(page, { ram: 0, owned: all(WEB), stock });
  await page.click('#play-defense');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const g = (window as any).game;
    const pass = async (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        g.update(1 / 60);
        for (let k = 0; k < 8; k++) await null;
      }
    };
    const wave = (n: number, count: number, speed = 0.001) => {
      g.wave = n;
      g.startWave();
      for (let i = 0; i < count; i++) g.zombies.spawn(speed, 'walker', g.eye.clone().set(i * 3 - 3, 0, -40 - i));
    };
    (window as any).lab = { g, pass, wave };
  });
}

test('the EMO stops those who are there, also a boss, and is ready again some waves later', async ({ page }) => {
  await lab(page);
  const seen = await page.evaluate(async () => {
    const { g, pass, wave } = (window as any).lab, { emo } = g.weapons;
    g.startRun();
    wave(20, 2, 4);
    await pass(1);
    const [first] = g.zombies.walking.filter((z: any) => z !== g.boss), { boss } = g;
    const at = () => [first.position.z, boss.position.z] as number[];
    g.fire('emo');
    const from = at();
    await pass(5);
    g.zombies.spawn(4, 'walker', g.eye.clone().set(0, 0, -80));
    const late = g.zombies.walking.at(-1), start = late.position.z;
    g.zombies.spawn(0.001, 'walker', first.position.clone().add({ x: 0.3, y: 0, z: -0.8 })); // Pushes from behind, in vain.
    await pass(5);
    const still = at(), came = late.position.z - start;
    await pass(12);
    const on = at(), rests = [emo.rest];
    for (const n of [21, 22]) { wave(n, 0); rests.push(emo.rest); }
    return { from, still, came, on, rests, ready: emo.ready };
  });
  expect(seen.still).toEqual(seen.from);
  expect(seen.came).toBeGreaterThan(5); // Who comes later walks on.
  for (const i of [0, 1]) expect(seen.on[i]).toBeGreaterThan(seen.from[i]);
  expect(seen.rests).toEqual([2, 1, 0]);
  expect(seen.ready).toBe(true);
});

test('with the target lock every toss is a headshot with twice the damage, but not the achievement', async ({ page }) => {
  await lab(page);
  const seen = await page.evaluate(async () => {
    const { g, pass, wave } = (window as any).lab;
    const toss = async (yaw: number) => {
      g.robot.arms[0].grip.add(g.robot.arms[0].wafer = Object.assign(g.stations[0].foup.slots.find((s: any) => s.wafer).wafer.clone(), { kind: null }));
      g.robot.arms[0].wafer.position.set(0, 0, 0);
      const { kills, score } = g.state;
      void g.toss(0.3, 0.2, yaw); // Weak and beside: it would miss.
      await pass(2);
      return { kills: g.state.kills - kills, score: g.state.score - score };
    };
    g.startRun();
    g.lots.order('silicon');
    await pass(8);
    wave(8, 1);
    g.fire('lock');
    const walker = await toss(0.3);
    wave(20, 0);
    await pass(0.1);
    g.zombies.walking = [g.boss];
    g.boss.position.set(0, 0, -40);
    const { hp } = g.boss;
    await toss(0.3);
    return { walker, lost: hp - g.boss.hp, rest: g.weapons.lock.rest };
  });
  expect(seen.walker.kills).toBe(1);
  expect(seen.lost).toBe(2);
  expect(seen.rest).toBe(2); // One wave later; it takes 3.
  expect(await page.evaluate(() => JSON.parse(localStorage['wafer-games.achievements-2'] ?? '{}').done ?? [])).not.toContain('headshot');
});

test('Kill All works once in a run, the scanner every few waves, and the others as often as there are supplies', async ({ page }) => {
  await lab(page, { laser: 1 });
  const seen = await page.evaluate(async () => {
    const { g, pass, wave } = (window as any).lab, { killall, litho, laser, xray, cryo } = g.weapons;
    g.startRun();
    const shots = [laser.shots, xray.shots, cryo.shots];
    wave(5, 3);
    g.fire('killall');
    await pass(0.5);
    const { kills } = g.state;
    wave(6, 3);
    g.fire('killall');
    await pass(0.5);
    const again = g.state.kills - kills;
    g.fire('litho');
    const waits: number[] = [];
    for (let n = 7; !litho.ready; n++) { waits.push(litho.rest); wave(n, 0); }
    cryo.shots = 1;
    g.fire('cryo');
    await pass(60);
    const empty = cryo.ready;
    g.startRun();
    return { shots, kills, again, waits, empty, back: [killall.ready, litho.ready, cryo.shots] };
  });
  expect(seen).toEqual({ shots: [12, 4, 2], kills: 3, again: 0, waits: [5, 4, 3, 2, 1], empty: false, back: [true, true, 2] });
});

test('a FOUP of special wafers is used up for the run, and back for the next one', async ({ page }) => {
  await lab(page, { explosive: 1 });
  const seen = await page.evaluate(async () => {
    const { g, pass } = (window as any).lab, left: number[] = [];
    g.startRun();
    left.push(g.lots.stock.explosive);
    for (let i = 0; i < 3; i++) {
      g.lots.order('explosive');
      await pass(0.2);
      left.push(g.lots.stock.explosive);
    }
    g.startRun();
    left.push(g.lots.stock.explosive);
    return left;
  });
  expect(seen).toEqual([2, 1, 0, 0, 2]);
});

test('a wave brings its RAM however its zombies drop, and those called by a boss bring none', async ({ page }) => {
  await lab(page);
  const earned = await page.evaluate(async () => {
    const { g, pass } = (window as any).lab;
    g.progress.level = ((level) => (track: string) => (track === 'yield' ? 0 : level(track)))(g.progress.level);
    g.startRun();
    g.wave = 6;
    g.startWave();
    for (let t = 0; t < 90 && g.state.phase === 'wave'; t++) {
      g.weapons.killall.shots = 1;
      g.fire('killall');
      await pass(1);
    }
    return g.state.earned;
  });
  expect(earned).toBeGreaterThanOrEqual(86); // 15 + 12 * 6 = 87, but for rounding.
  expect(earned).toBeLessThanOrEqual(87);
});

test('the first waves are easier until a run has got past wave 5', async ({ page }) => {
  await open(page);
  await page.click('#play-defense');
  const horde = () => page.evaluate(() => {
    const g = (window as any).game;
    g.startRun();
    g.wave = 1;
    g.startWave();
    return g.state.horde as number;
  });
  expect(await horde()).toBe(3);
  for (const [wave, count] of [[5, 3], [6, 5]]) {
    await page.evaluate((wave) => (window as any).game.scores.addRun({ score: 10, wave, kills: 1, seconds: 9, upgrades: 0 }), wave);
    expect(await horde()).toBe(count);
  }
});
