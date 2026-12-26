import type { Page } from '@playwright/test';
import { NIGHT } from '../../src/balance';
import { expect, open, test } from './game';

/** Opens Zombie attack with these upgrades, paused, with helpers in `window.raid`: `wave` begins a wave and adds these zombies, `alone` lets time pass with nobody but the given ones, `badge` is what stands next to the progress. */
async function raid(page: Page, owned = ['servo1', 'port1', 'curtain1', 'ionizer1']) {
  await open(page, { ram: 0, owned });
  await page.click('#play-defense');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const g = (window as any).game;
    const pass = async (seconds: number) => {
      for (let t = 0; t < seconds - 1e-6; t += 1 / 60) {
        g.update(1 / 60);
        for (let k = 0; k < 8; k++) await null;
      }
    };
    /** Each one: kind, x, z. */
    const wave = (n: number, ...who: [string, number, number][]) => {
      g.wave = n;
      g.startWave();
      return who.map(([kind, x, z]) => {
        g.zombies.spawn(5, kind, g.eye.clone().set(x, 0, z));
        return g.zombies.walking.at(-1);
      });
    };
    /** Drops the zombies that the wave itself has sent, so that only the given ones are left. */
    const only = (...keep: any[]) => { g.zombies.walking = g.zombies.walking.filter((z: any) => keep.includes(z)); };
    const alone = async (seconds: number, ...keep: any[]) => { for (let t = 0; t < seconds - 1e-6; t += 0.1) { await pass(0.1); only(...keep); } };
    const badge = () => { const b = document.querySelector<HTMLElement>('#raid')!; return b.hidden ? 'none' : b.classList.contains('out') ? 'out' : 'attacked'; };
    (window as any).raid = { g, pass, wave, alone, badge };
  });
}

test('a saboteur that is left alone breaks the ionizer until the next wave, and then comes for the robot', async ({ page }) => {
  await raid(page);
  const seen = await page.evaluate(async () => {
    const { g, wave, alone, badge } = (window as any).raid, { ionizer } = g;
    g.startRun();
    const [walker, saboteur] = wave(15, ['walker', 5, -38], ['saboteur', 0, -46]);
    await alone(3, walker, saboteur);
    const during = { broken: ionizer.broken, badge: badge(), z: saboteur.position.z, danger: ionizer.danger, slowed: walker.ionized };
    await alone(6, walker, saboteur);
    const after = { broken: ionizer.broken, badge: badge(), slowed: walker.ionized, phase: g.state.phase };
    // Another two pass while it is out: one who would only walk, and one who came to break it.
    const late = ['walker', 'saboteur'].map((kind, i) => { g.zombies.spawn(5, kind, g.eye.clone().set(i * 6 - 3, 0, -45)); return g.zombies.walking.at(-1); });
    const from = saboteur.position.z;
    await alone(3, saboteur, ...late);
    const passed = [saboteur, ...late].map((z) => ({ ionized: z.ionized, through: z.position.z > -40 }));
    const came = saboteur.position.z - from;
    const [next] = wave(16, ['walker', 0, -42]);
    await alone(1.5, next);
    return { during, after, passed, came, next: { broken: ionizer.broken, badge: badge(), slowed: next.ionized } };
  });
  expect(seen.during).toMatchObject({ broken: false, badge: 'attacked', slowed: true });
  expect(seen.during.z).toBeLessThan(-40);
  expect(seen.during.danger).toBeGreaterThan(0.2);
  expect(seen.after).toEqual({ broken: true, badge: 'out', slowed: true, phase: 'wave' }); // Whoever was slowed stays so.
  expect(seen.passed).toEqual([0, 1, 2].map(() => ({ ionized: false, through: true })));
  expect(seen.came).toBeGreaterThan(5);
  expect(seen.next).toEqual({ broken: false, badge: 'none', slowed: true });
});

test('saboteurs that are bonked in time leave the ionizer working, also two at once', async ({ page }) => {
  await raid(page);
  const seen = await page.evaluate(async () => {
    const { g, wave, alone, badge } = (window as any).raid, { ionizer } = g;
    g.startRun();
    const [a, b] = wave(15, ['saboteur', -3, -43], ['saboteur', 3, -46]);
    await alone(4, a, b);
    const both = { badge: badge(), at: [a.hammering, b.hammering], ahead: a.hammered > b.hammered };
    const { bonked } = g.state;
    g.weapons.hit(a, 1, 'wafer');
    await alone(1, b);
    const one = { badge: badge(), danger: ionizer.danger, clock: b.hammered / 6 };
    g.weapons.hit(b, 1, 'wafer');
    const counted = g.state.bonked - bonked;
    g.zombies.spawn(5, 'walker', g.eye.clone().set(0, 0, -42));
    const walker = g.zombies.walking.at(-1);
    await alone(4, walker);
    return { both, one, counted, badge: badge(), broken: ionizer.broken, slowed: walker.ionized };
  });
  expect(seen.both).toEqual({ badge: 'attacked', at: [true, true], ahead: true });
  expect(seen.one.badge).toBe('attacked');
  expect(seen.one.danger).toBeCloseTo(seen.one.clock, 1); // Each works for itself.
  expect(seen).toMatchObject({ counted: 2, badge: 'none', broken: false, slowed: true });
});

test('the EMO stops a saboteur at work, and the chill slows its work', async ({ page }) => {
  await raid(page, ['servo1', 'port1', 'curtain1', 'ionizer1', 'laser1', 'cryo1', 'emo1']);
  const seen = await page.evaluate(async () => {
    const { g, wave, alone } = (window as any).raid;
    const work = async (weapon?: string) => {
      g.startRun();
      const [z] = wave(15, ['saboteur', 0, -42.1]);
      await alone(1, z);
      if (weapon) g.fire(weapon);
      const before = z.hammered;
      await alone(3, z);
      return z.hammered - before;
    };
    return { plain: await work(), chill: await work('cryo'), emo: await work('emo') };
  });
  expect(seen.plain).toBeCloseTo(3, 0);
  expect(seen.chill).toBeGreaterThan(0.4);
  expect(seen.chill).toBeLessThan(1.2);
  expect(seen.emo).toBe(0);
});

test('the wave sends saboteurs from the far end, only with the ionizer, and they count like the others', async ({ page }) => {
  const wave = () => page.evaluate(async () => {
    const { g, pass } = (window as any).raid;
    const send = async (n: number) => {
      g.startRun();
      g.wave = n;
      g.startWave();
      const { horde } = g.state, seen = new Set<any>();
      for (let t = 0; t < 90 && g.state.phase === 'wave'; t += 0.1) {
        await pass(0.1);
        for (const z of [...g.zombies.walking]) {
          if (z.kind === 'saboteur' && !seen.has(z)) seen.add(Object.assign(z, { start: z.position.z }));
          g.weapons.hit(z, Infinity, 'killall');
        }
      }
      return { saboteurs: seen.size, far: [...seen].every((z) => z.start < -70 && !z.way), all: g.state.bonked === horde, phase: g.state.phase };
    };
    return [await send(14), await send(15), await send(27)];
  });
  await raid(page);
  expect(await wave()).toEqual([0, 2, 3].map((saboteurs) => ({ saboteurs, far: true, all: true, phase: 'cleared' })));
  await page.evaluate(() => localStorage.setItem('wafer-games.progress-2', JSON.stringify({ stock: {}, ram: 0, owned: ['servo1', 'port1', 'curtain1'] })));
  await raid(page);
  expect((await wave()).map((w) => w.saboteurs)).toEqual([0, 0, 0]);
});

test('a new run and another mode find the ionizer whole again', async ({ page }) => {
  await raid(page);
  const broken = () => page.evaluate(async () => {
    const { g, wave, alone } = (window as any).raid;
    g.startRun();
    const [z] = wave(15, ['saboteur', 0, -42.1]);
    await alone(6.5, z);
    return g.ionizer.broken as boolean;
  });
  const now = () => page.evaluate(() => { const { ionizer, zombies } = (window as any).game; return { broken: ionizer.broken, danger: ionizer.danger, walking: zombies.walking.length }; });
  const whole = { broken: false, danger: 0, walking: 0 };
  expect(await broken()).toBe(true);
  await page.evaluate(() => (window as any).game.startRun());
  expect(await now()).toEqual(whole);
  expect(await broken()).toBe(true);
  await page.click('#play-practice');
  expect(await now()).toEqual(whole);
});

test('a carrier that falls on a saboteur at work bonks it, and the ionizer is safe', async ({ page }) => {
  await raid(page);
  const seen = await page.evaluate(async () => {
    const { g, wave, alone, badge } = (window as any).raid;
    g.startRun();
    const [z] = wave(15, ['saboteur', 5, -42.1]);
    await alone(3, z);
    const during = { at: z.hammering, badge: badge() };
    const car = g.oht.targets[0], { bonked } = g.state;
    Object.assign(car, { x: z.position.x, z: z.position.z, speed: 0 });
    g.oht.drop(car);
    await alone(2, z);
    const down = !g.zombies.walking.includes(z), counted = g.state.bonked - bonked;
    await alone(5);
    return { during, down, counted, broken: g.ionizer.broken, badge: badge() };
  });
  expect(seen).toEqual({ during: { at: true, badge: 'attacked' }, down: true, counted: 1, broken: false, badge: 'none' });
});

test('in the Night Shift saboteurs come with the surges, and a broken ionizer works again after the time of one', async ({ page }) => {
  await raid(page);
  const seen = await page.evaluate(async (turn) => {
    const { g, pass, alone, badge } = (window as any).raid, { ionizer } = g;
    /** The saboteurs of the surge that begins at this second. */
    const surge = async (from: number) => {
      g.startNight();
      g.startWave();
      g.lasted = from;
      const seen = new Set<any>();
      for (let t = 0; t < turn - 0.5; t += 0.1) {
        await pass(0.1);
        for (const z of [...g.zombies.walking]) {
          if (z.kind === 'saboteur') seen.add(z);
          g.weapons.hit(z, Infinity, 'killall');
        }
      }
      return seen.size;
    };
    const came = [await surge(0), await surge(3 * turn), await surge(9 * turn)];
    g.startNight();
    g.startWave();
    g.lasted = 3 * turn;
    g.zombies.spawn(5, 'saboteur', g.eye.clone().set(0, 0, -42.1));
    await alone(6.5, g.zombies.walking.at(-1));
    const broken = { broken: ionizer.broken, badge: badge() };
    await alone(turn - 3);
    const later = ionizer.broken; // Also past the start of the next surge.
    await alone(3);
    return { came, broken, later, end: { broken: ionizer.broken, badge: badge(), phase: g.state.phase } };
  }, NIGHT.turn);
  expect(seen.came[0]).toBe(0);
  expect(seen.came[1]).toBeGreaterThanOrEqual(1); // Their number varies, as the crowd comes at random.
  expect(seen.came[1]).toBeLessThanOrEqual(2);
  expect(seen.came[2]).toBeGreaterThanOrEqual(2);
  expect(seen.came[2]).toBeLessThanOrEqual(4);
  expect(seen).toMatchObject({ broken: { broken: true, badge: 'out' }, later: true, end: { broken: false, badge: 'none', phase: 'wave' } });
});
