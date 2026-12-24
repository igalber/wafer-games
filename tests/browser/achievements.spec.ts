import type { Page } from '@playwright/test';
import { WEB, type WebNode } from '../../src/balance';
import { expect, loaded, open, pass, play, test } from './game';

const all = (n: WebNode): string[] => [n.id, ...n.next.flatMap(all)];
const everything = { ram: 0, owned: all(WEB) };
const earned = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('wafer-games.achievements') ?? '{}').done ?? []) as string[]);

/** Starts a wave of a new run, with this many zombies of a kind standing in a row. The wave's own come later, and far away. */
async function face(page: Page, wave: number, count: number, { kind = 'walker', first = 22, gap = 5 } = {}) {
  await page.evaluate(({ wave, count, kind, first, gap }) => {
    const g = (window as any).game;
    g.startRun();
    g.wave = wave;
    g.startWave();
    for (let i = 0; i < count; i++) g.zombies.spawn(0.001, kind, g.camera.position.clone().set(0, 0, -first - i * gap));
  }, { wave, count, kind, first, gap });
}
/** Puts a wafer of this kind on the robot and tosses it straight ahead. */
async function toss(page: Page, kind: string | null, aim = 0, power = 0.9) {
  await page.evaluate(async ({ kind, aim, power }) => {
    const g = (window as any).game;
    const step = async (n: number) => {
      for (let i = 0; i < n; i++) {
        g.update(1 / 60);
        for (let k = 0; k < 8; k++) await null;
      }
    };
    if (!g.stations[0].foup) { // It waits for an order. The FOUP need not arrive: the wafer is taken out of it in the air.
      g.lots.order('silicon');
      await step(1);
    }
    const slot = g.stations[0].foup.slots.find((s: any) => s.wafer);
    const wafer = slot.wafer;
    slot.wafer = null;
    wafer.kind = kind;
    wafer.position.set(0, 0, 0);
    g.robot.arms[0].grip.add(wafer);
    g.robot.arms[0].wafer = wafer;
    void g.toss(power, 0.5, aim);
    await step(90);
  }, { kind, aim, power });
}
async function fire(page: Page, weapon: string, seconds = 0.5) {
  await page.evaluate((weapon) => {
    const g = (window as any).game;
    g.fire(weapon);
    if (weapon === 'laser' || weapon === 'xray') g.autoStep();
  }, weapon);
  await pass(page, 'game', seconds);
}
/** Opens Zombie attack and pauses it, so that time passes only when a test says so. */
async function begin(page: Page, saved = everything) {
  await open(page, saved);
  await page.click('#play-defense');
  await page.keyboard.press('Escape');
}

test('a first bonk shows a toast, and is kept in the list', async ({ page }) => {
  await open(page);
  await expect(page.locator('#badge-count')).toHaveText('0 of 34');
  await page.click('#open-badges');
  await expect(page.locator('#badge-list li')).toHaveCount(34);
  await expect(page.locator('#badge-list li.done')).toHaveCount(0);
  await expect(page.locator('#badge-list b', { hasText: '???' })).toHaveCount(7);
  await expect(page.locator('#badge-list')).not.toContainText('Using a Fab to Kill a Fly');
  await page.keyboard.press('Escape');
  await expect(page.locator('#badges')).toBeHidden();
  await expect(page.locator('#menu')).toBeVisible();

  await page.click('#play-defense');
  await play(page, 'game', '#over', 900);
  await expect(page.locator('.toast')).toContainText('First Silicon');
  expect(await earned(page)).toContain('first');

  const kills = await page.evaluate(() => (window as any).game.state.kills as number);
  await page.reload();
  await loaded(page);
  await page.click('#open-badges');
  await expect(page.locator('[data-id=first]')).toHaveClass('done');
  await expect(page.locator('[data-id=bonks]')).toContainText(`${kills} of 1000`);
  await expect(page.locator('#menu-bonked')).toHaveText(String(kills));
});

test('the menu counts shattered wafers and bonked zombies over several runs, but not while cheating', async ({ page }) => {
  await page.addInitScript(() => { localStorage['wafer-games.achievements'] ??= '{"done":["first"],"bonks":1233,"shattered":45677}'; });
  await begin(page);
  const shattered = page.locator('#menu-shattered'), bonked = page.locator('#menu-bonked');
  await expect(shattered).toHaveText('45,677');
  await expect(bonked).toHaveText('1,233');
  await face(page, 2, 1);
  await toss(page, null);
  await page.reload();
  await loaded(page);
  await expect(shattered).toHaveText('45,678');
  await expect(bonked).toHaveText('1,234');

  await page.evaluate(() => { localStorage['wafer-games.cheat'] = '1'; });
  await page.reload();
  await loaded(page);
  await face(page, 2, 1);
  await toss(page, null);
  expect(await page.evaluate(() => (window as any).game.state.kills)).toBe(1);
  await page.reload();
  await loaded(page);
  await expect(shattered).toHaveText('45,678');
  await expect(bonked).toHaveText('1,234');
});

test('what was reached before is granted without toasts', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('wafer-games.best', '36');
    localStorage.setItem('wafer-games.best-score', '500');
  });
  await open(page, everything);
  expect((await earned(page)).sort()).toEqual(['die-shot', 'dual-arm', 'first', 'full-tree', 'ram', 'sil3']);
  await expect(page.locator('#badge-count')).toHaveText('6 of 34');
  await expect(page.locator('.toast')).toHaveCount(0);
});

test('damaged storage starts afresh, and unknown ids are dropped', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('wafer-games.achievements', '{"done":["sic","nonsense"],"bonks":"many","shattered":-3}'));
  await open(page);
  await expect(page.locator('#badge-count')).toHaveText('1 of 34');
  for (const id of ['#menu-shattered', '#menu-bonked']) await expect(page.locator(id)).toHaveText('0');
});

test('buying the second arm earns its achievement', async ({ page }) => {
  await open(page, { ram: 128, owned: ['servo1', 'port1', 'servo2'] });
  await page.click('#play-defense');
  expect(await earned(page)).toEqual([]);
  await page.evaluate(() => document.querySelector<HTMLElement>('#world button[aria-label^="Second arm"]')!.click());
  await page.click('#buy');
  expect(await earned(page)).toEqual(['dual-arm']);
  await expect(page.locator('.toast')).toContainText('Dual Damascene');
});

test('1000 bonks are counted over several runs', async ({ page }) => {
  await page.addInitScript(() => { localStorage['wafer-games.achievements'] ??= '{"done":["first"],"bonks":998}'; });
  await begin(page);
  await face(page, 2, 1);
  await fire(page, 'killall');
  expect(await earned(page)).not.toContain('bonks');
  await face(page, 2, 1);
  await fire(page, 'killall');
  expect(await earned(page)).toContain('bonks');
});

test('special wafers', async ({ page }) => {
  await begin(page);
  await face(page, 8, 3);
  await toss(page, 'sic');
  expect(await earned(page)).not.toContain('sic');
  await face(page, 8, 4);
  await toss(page, 'sic');
  expect(await earned(page)).toContain('sic');

  await face(page, 8, 2);
  await toss(page, 'ricochet');
  expect(await earned(page)).not.toContain('altic');
  await face(page, 8, 3);
  await toss(page, 'ricochet');
  expect(await earned(page)).toContain('altic');

  await face(page, 8, 5, { gap: 1 });
  await toss(page, 'explosive');
  expect(await earned(page)).not.toContain('blast');
  await face(page, 8, 6, { gap: 1 });
  await toss(page, 'explosive');
  expect(await earned(page)).toContain('blast');
});

test('weapons', async ({ page }) => {
  await begin(page);
  for (const [id, weapon, enough, kind] of [
    ['plasma', 'laser', 3, 'plasma'], ['xray', 'xray', 8, 'walker'], ['litho', 'litho', 20, 'walker'], ['kill-all', 'killall', 30, 'walker'],
  ] as const) {
    await face(page, 8, enough - 1, { kind, gap: 1 });
    await fire(page, weapon, 4);
    expect(await earned(page), `${id} with one too few`).not.toContain(id);
    await face(page, 8, enough, { kind, gap: 1 });
    await fire(page, weapon, 4);
    expect(await earned(page), id).toContain(id);
  }
  expect(await earned(page)).not.toContain('fly');
  await face(page, 8, 1);
  await fire(page, 'killall');
  expect(await earned(page)).toContain('fly');
});

test('three walkers are no plasma for the laser', async ({ page }) => {
  await begin(page);
  await face(page, 8, 3);
  await fire(page, 'laser', 2);
  expect(await earned(page)).not.toContain('plasma');
});

test('a last-second save needs a wafer', async ({ page }) => {
  await begin(page, { ram: 0, owned: ['servo1', 'laser1'] });
  await face(page, 8, 1, { first: 7 });
  await fire(page, 'laser');
  expect(await earned(page)).not.toContain('edge');
  await face(page, 8, 1, { first: 9 });
  await toss(page, null);
  expect(await earned(page)).not.toContain('edge');
  await face(page, 8, 1, { first: 7 });
  await toss(page, null);
  expect(await earned(page)).toContain('edge');
});

test('bosses, with and without help', async ({ page }) => {
  await begin(page, { ram: 0, owned: all(WEB).filter((id) => !/^(curtain|bar|mat)/.test(id)) });
  await face(page, 10, 0);
  await pass(page, 'game', 1);
  await fire(page, 'killall');
  expect(await earned(page)).toContain('manager');
  expect(await earned(page)).not.toContain('auditor');
  expect(await earned(page)).not.toContain('wafers-only');

  for (const [wave, weapon] of [[20, 'cryo'], [30, null]] as const) {
    await face(page, wave, 0);
    if (weapon) await fire(page, weapon, 0.1);
    await page.evaluate(() => {
      const { boss } = (window as any).game;
      boss.hp = 1;
      boss.position.set(0, 0, -20);
    });
    await toss(page, null);
    expect(await page.evaluate(() => (window as any).game.boss)).toBeNull();
    if (weapon) expect(await earned(page)).not.toContain('wafers-only');
  }
  expect(await earned(page)).toEqual(expect.arrayContaining(['auditor', 'wafers-only']));
});

/** Drops the rest of the wave as it comes, and waits for the next one. */
const finish = (page: Page) => page.evaluate(async () => {
  const g = (window as any).game;
  const wave = g.state.wave;
  for (let i = 0; i < 6000 && g.state.wave === wave && g.state.phase !== 'over'; i++) {
    g.weapons.killall.cool = 0;
    if (g.state.walking) g.fire('killall');
    g.update(1 / 30);
    for (let k = 0; k < 8; k++) await null;
  }
  return g.state;
});

test('a wave without a miss', async ({ page }) => {
  await begin(page);
  for (const [tosses, misses] of [[4, 0], [5, 1], [5, 0]]) {
    await face(page, 5, 0);
    for (let i = 0; i < tosses + misses; i++) {
      const miss = i >= tosses;
      await page.evaluate((miss) => {
        const g = (window as any).game;
        for (const z of [...g.zombies.walking]) z.position.set(miss ? 12.5 : 0, 0, miss ? -100 : -20);
        if (!miss && !g.zombies.walking.length) g.zombies.spawn(0.001, 'walker', g.camera.position.clone().set(0, 0, -20));
      }, miss);
      await toss(page, null, miss ? 1 : 0);
    }
    expect((await finish(page)).phase).toBe('wave');
    const got = await earned(page);
    if (tosses === 5 && !misses) expect(got).toContain('yield');
    else expect(got, `${tosses} hits, ${misses} misses`).not.toContain('yield');
  }
});

test('all three safety devices trip in one wave', async ({ page }) => {
  await begin(page);
  await face(page, 3, 2, { first: 5, gap: 0.2 });
  await pass(page, 'game', 0.2);
  await finish(page);
  expect(await earned(page)).not.toContain('interlock');
  await face(page, 3, 3, { first: 5, gap: 0.2 });
  await pass(page, 'game', 0.2);
  expect(await earned(page)).not.toContain('interlock'); // Not before the wave is cleared.
  await finish(page);
  expect(await earned(page)).toContain('interlock');
});

test('wave 5 with one upgrade, but not with two', async ({ page }) => {
  await begin(page, { ram: 24, owned: ['servo1'] });
  await face(page, 4, 0);
  expect(await earned(page)).not.toContain('legacy');
  await page.click('#play-defense');
  await page.click('#buy');
  await face(page, 5, 0);
  expect(await earned(page)).not.toContain('legacy');
  await page.evaluate(() => localStorage.setItem('wafer-games.progress', '{"ram":0,"owned":["servo1"]}'));
  await page.reload();
  await loaded(page);
  await face(page, 5, 0);
  expect(await earned(page)).toContain('legacy');
});

test('hidden ones: a loss in wave 1, and a wafer held too long', async ({ page }) => {
  await begin(page, { ram: 0, owned: [] });
  await face(page, 2, 1, { first: 1 });
  await pass(page, 'game', 0.2);
  expect(await earned(page)).not.toContain('scrapped');
  await face(page, 1, 1, { first: 1 });
  await pass(page, 'game', 0.2);
  expect(await earned(page)).toContain('scrapped');

  const hold = (seconds: number) => page.evaluate(async (seconds) => {
    const g = (window as any).game;
    const slot = g.stations[0].foup.slots.find((s: any) => s.wafer);
    g.robot.arms[0].wafer = slot.wafer;
    g.robot.arms[0].grip.add(slot.wafer);
    slot.wafer = null;
    for (let t = 0; t < seconds; t += 1 / 30) {
      for (const z of g.zombies.walking) z.position.z = -80;
      g.update(1 / 30);
      await null;
    }
  }, seconds);
  await face(page, 1, 1);
  await hold(55);
  expect(await earned(page)).not.toContain('queue-time');
  await face(page, 1, 1);
  await hold(61);
  expect(await earned(page)).toContain('queue-time');
});

test('Olympics', async ({ page }) => {
  await open(page);
  await page.click('#play-olympics');
  await page.keyboard.press('Escape');
  /** Plays a lot. The first few wafers meet someone on their way, and everyone keeps clear of the others. */
  const lot = (hurt: number, power: number) => page.evaluate(async ({ hurt, power }) => {
    const o = (window as any).olympics;
    let thrown = 0;
    if (o.state.state === 'done') o.key(' ');
    for (let i = 0; i < 20000 && !(thrown && o.state.state === 'done'); i++) {
      if (o.state.state === 'port' && i % 6 === 0) o.key(' ');
      if (o.state.state === 'held') {
        thrown++;
        void o.toss(power, 0.75, 0);
      }
      o.crew.working.forEach((p: any, n: number) => { p.root.position.x = 100; if (!n && thrown <= hurt) p.root.position.set(0, 0, -12); });
      o.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
    return document.querySelector('#lot-text')!.textContent;
  }, { hurt, power });
  expect(await lot(2, 0.6)).toContain('with 2 injured');
  expect(await earned(page)).toEqual([]);
  expect(await lot(3, 0.6)).toContain('with 3 injured');
  expect(await earned(page)).toEqual(['ehs']);
  expect(await lot(0, 1)).not.toContain('injured');
  expect((await earned(page)).sort()).toEqual(['die-shot', 'ehs', 'zero-defects']);
  await lot(8, 0.6);
  expect(await earned(page)).toContain('negative-yield');
  expect(await page.evaluate(() => JSON.parse(localStorage['wafer-games.achievements']).shattered)).toBe(32);
});

/** Restarts Practice and throws once for each entry: a number closes an error message of that kind, null misses. */
async function practise(page: Page, throws: (number | null)[]) {
  if (await page.locator('#menu').isHidden()) await page.keyboard.press('Escape');
  await page.click('#play-practice');
  await page.keyboard.press('Escape');
  const thrown = await page.evaluate(async (throws) => {
    const g = (window as any).practice;
    for (let i = 0; i < 30000 && g.state.thrown < throws.length; i++) {
      const want = throws[g.state.thrown];
      for (const d of g.dialogs.open) {
        d.age = 0;
        if (want !== null) d.look = want;
        const { position } = d.mesh;
        d.struck = (_: unknown, at: any) => want !== null && at.z < position.z;
      }
      if (i % 6 === 0) g.key(' ');
      g.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
    return g.state.thrown;
  }, throws);
  expect(thrown).toBe(throws.length);
}

test('Practice: kinds of errors, retries and misses', async ({ page }) => {
  await open(page);
  await practise(page, [0, 1, 2, 3, null, null, 0]);
  expect(await earned(page)).toEqual([]);
  await practise(page, [4, 4, 4, 4]); // Not added to the four kinds of the session before.
  expect(await earned(page)).toEqual([]);
  await practise(page, [4, 4, 4, 4, 4]);
  expect(await earned(page)).toEqual(['unknown']);
  await practise(page, [0, 1, 2, 3, 4]);
  expect(await earned(page)).toEqual(['unknown', 'all-errors']);
  await practise(page, [null, null, null, 0]);
  expect(await earned(page)).toEqual(['unknown', 'all-errors', 'retry']);
  await practise(page, Array(9).fill(null));
  expect(await earned(page)).not.toContain('no-repro');
  await practise(page, Array(10).fill(null));
  expect(await earned(page)).toContain('no-repro');
});

test('Practice: 100% accuracy, and an error that nobody closes', async ({ page }) => {
  await open(page);
  await practise(page, [null, ...Array(20).fill(0)]);
  expect(await earned(page)).not.toContain('flawless');
  await practise(page, Array(19).fill(0));
  expect(await earned(page)).not.toContain('flawless');
  await practise(page, Array(20).fill(0));
  expect(await earned(page)).toContain('flawless');

  await practise(page, []);
  await pass(page, 'practice', 118);
  expect(await earned(page)).not.toContain('wont-fix');
  await pass(page, 'practice', 5);
  expect(await earned(page)).toContain('wont-fix');
});
