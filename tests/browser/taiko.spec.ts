import type { Page } from '@playwright/test';
import { expect, open, pass, test } from './game';

const START = { ram: 0, owned: ['servo1', 'explosive1', 'blast1', 'taiko1'] };
const MASKS = { ram: 0, owned: [...START.owned, 'mask1', 'taikomask1'] };

/** Two zombies in line, the second far behind the first, and a wafer of this kind on the robot. */
async function face(page: Page, kind: string | null) {
  await page.evaluate(async (kind) => {
    const g = (window as any).game;
    g.startRun();
    g.lots.order('taiko');
    g.update(1 / 60);
    for (let k = 0; k < 8; k++) await null;
    g.wave = 8;
    g.startWave();
    const at = (z: number) => g.camera.position.clone().set(0, 0, z);
    g.zombies.spawn(4, 'walker', at(-25));
    g.zombies.spawn(4, 'walker', at(-50));
    const slot = g.stations[0].foup.slots.find((s: any) => s.wafer), { wafer } = slot, [arm] = g.robot.arms;
    slot.wafer = null;
    wafer.kind = kind;
    wafer.position.set(0, 0, 0);
    arm.grip.add(wafer);
    arm.wafer = wafer;
  }, kind);
}
/** Where the two still stand, from near to far. */
const left = (page: Page) => page.evaluate(() => (window as any).game.zombies.walking.map((z: any) => (z.distance < 40 && Math.abs(z.position.x) < 4 ? 'near' : z.distance < 60 ? 'far' : 'new')).filter((s: string) => s !== 'new'));

for (const [name, kind, bend, stays] of [
  ['a curve goes around the one in front, to the right', 'taiko', 0.5, ['near']],
  ['and to the left', 'taiko', -0.5, ['near']],
  ['a straight swipe flies straight', 'taiko', 0, ['far']],
  ['other wafers fly straight whatever the swipe', null, 0.5, ['far']],
] as const) {
  test(`TAIKO: ${name}`, async ({ page }) => {
    await open(page, START);
    await page.click('#play-defense');
    await page.keyboard.press('Escape');
    await face(page, kind);
    await page.evaluate((bend) => void (window as any).game.toss(0.9, 0.5, 0, bend, 50), bend);
    await pass(page, 'game', 1.6);
    expect(await left(page)).toEqual(stays);
  });
}

test('TAIKO: a curved swipe shows its curve, and sends the wafer around the one in front', async ({ page }) => {
  await open(page, START);
  await page.click('#play-defense');
  await page.click('#run');
  await face(page, 'taiko');
  // The game runs on during the swipe, for longer on a slow machine, so nobody walks and nobody else comes.
  await page.evaluate(() => {
    const { zombies } = (window as any).game;
    for (const z of zombies.walking) z.speed = 0;
    zombies.spawn = () => false;
  });
  // From the robot to the second zombie, on an arc.
  const [from, to] = await page.evaluate(() => {
    const { camera, zombies } = (window as any).game;
    const on = (p: any) => { p.project(camera); return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight }; };
    const z = zombies.walking.find((o: any) => o.distance > 40).position.clone();
    return [on(z.clone().set(0, 2.6, 0)), on(z.setY(2.6))];
  });
  const at = (k: number) => [from.x + (to.x - from.x) * k + Math.sin(k * Math.PI) * 90, from.y + (to.y - from.y) * k] as const;
  await page.mouse.move(...at(0));
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(...at(i / 10));
  expect(await page.evaluate(() => (window as any).game.curving)).toBe(true);
  await page.mouse.up();
  await pass(page, 'game', 1.8);
  expect(await left(page)).toEqual(['near']);
});

for (const [name, saved, kind, bounces] of [
  ['silicon with its mask bounces once', MASKS, null, 1],
  ['TAIKO with its mask bounces once', MASKS, 'taiko', 1],
  ['other special wafers never bounce', MASKS, 'sic', 0],
  ['without the masks the floor breaks them', START, null, 0],
] as const) {
  test(`Reflective mask: ${name}`, async ({ page }) => {
    await open(page, saved);
    await page.click('#play-defense');
    await page.keyboard.press('Escape');
    await face(page, kind);
    const seen = await page.evaluate(async () => {
      const g = (window as any).game, wafer = g.robot.arms[0].wafer;
      for (const z of g.zombies.walking) z.position.set(100, 0, -100); // Nobody in the way.
      void g.toss(0.3, 0, 0);
      let bounces = 0, falling = false, last = 0, thrown = false;
      for (let i = 0; i < 400; i++) {
        for (const z of g.zombies.walking) z.position.set(100, 0, -100);
        g.update(1 / 120);
        for (let k = 0; k < 8; k++) await null;
        thrown ||= !g.robot.arms[0].wafer;
        if (!thrown) continue;
        if (!wafer.parent) return { bounces, broken: true };
        const { y } = wafer.position;
        if (falling && y > last) bounces++;
        falling = y < last;
        last = y;
      }
      return { bounces, broken: false };
    });
    expect(seen).toEqual({ bounces, broken: true });
  });
}

for (const [kind, wafer, stands] of [['frozen', 'taiko', 0], ['plasma', 'taiko', 1], ['frozen', null, 1]] as const) {
  test(`${wafer ?? 'silicon'} ${stands ? 'does not drop' : 'drops'} a ${kind} zombie in one hit`, async ({ page }) => {
    await open(page, START);
    await page.click('#play-defense');
    await page.keyboard.press('Escape');
    await face(page, wafer);
    await page.evaluate((kind) => {
      const g = (window as any).game;
      g.zombies.clear();
      g.zombies.spawn(4, kind, g.camera.position.clone().set(0, 0, -30));
      (window as any).target = g.zombies.walking[0];
      void g.toss(0.9, 0.5, 0);
    }, kind);
    await pass(page, 'game', 1);
    const seen = await page.evaluate(() => {
      const { hp, most } = (window as any).target;
      return { hit: hp < most, stands: Number(hp > 0) };
    });
    expect(seen).toEqual({ hit: true, stands });
  });
}
