import { expect, open, play, test } from './game';

test('a lot of 8 wafers ends with its result, and the next one starts', { tag: '@critical' }, async ({ page }) => {
  await open(page);
  await page.click('#play-olympics');
  await expect(page.locator('#left')).toHaveText('8');
  await play(page, 'olympics', '#lot', 300);
  await expect(page.locator('#lot')).toBeVisible();
  await expect(page.locator('#lot-text')).toContainText('Lot total');
  await expect(page.locator('#left')).toHaveText('0');
  const best = await page.evaluate(() => Number(localStorage.getItem('wafer-games.best')));
  expect(best).toBeGreaterThan(5);
  expect(best).toBeLessThan(200);

  await page.click('#next-lot');
  await expect(page.locator('#lot')).toBeHidden();
  await page.evaluate(async () => {
    for (let i = 0; i < 600; i++) {
      (window as any).olympics.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
  });
  await expect(page.locator('#left')).toHaveText('8');
});

test('whoever is hit stays down hurt, colleagues are shocked, and a new game starts with everybody well', async ({ page }) => {
  await open(page);
  await page.click('#play-olympics');
  const seen = await page.evaluate(() => {
    const o = (window as any).olympics, { crew } = o, from = o.camera.position.clone().set(0, 5, 0);
    const wait = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 30) crew.update(1 / 30, from); };
    /** Instances of the torso, the first batch; everybody has one. */
    const drawn = () => crew.root.children[0].children[0].count;
    wait(0.1);
    const before = { moods: crew.working.map((p: any) => p.mood), all: drawn() };
    const at = crew.working[0].root.position.clone().setY(2);
    const hit = !!crew.hit(at, at.clone().set(0, 0, -10));
    wait(1);
    const after = { near: crew.working[0].mood, far: crew.working.at(-1).mood, victim: crew.bodies[0].mood, all: drawn() };
    wait(6);
    return { before, hit, after, later: crew.working[0].mood, still: crew.bodies[0].mood };
  });
  expect(new Set(seen.before.moods)).toEqual(new Set(['calm']));
  expect(seen).toMatchObject({ hit: true, after: { near: 'shocked', far: 'calm', victim: 'hurt', all: seen.before.all }, later: 'calm', still: 'hurt' });
  expect(seen.before.all).toBeGreaterThan(5);

  // Leaving and coming back moves the same meshes to a new crew.
  await page.click('#pause');
  await page.click('#play-practice');
  await page.click('#pause');
  await page.click('#play-olympics');
  const again = await page.evaluate(() => {
    const { crew } = (window as any).olympics;
    return { injured: crew.injured, bodies: crew.bodies.length, meshes: crew.root.children[0].children.length > 0 };
  });
  expect(again).toEqual({ injured: 0, bodies: 0, meshes: true });
});
