import type { Page } from '@playwright/test';
import { WEB, type WebNode } from '../../src/balance';
import { expect, open, pass, test } from './game';

const all = (n: WebNode): string[] => [n.id, ...n.next.flatMap(all)];
const everything = { ram: 0, owned: all(WEB) };
const box = async (page: Page, id: string) => (await page.locator(id).boundingBox())!;
/** Opens Zombie attack with every upgrade and pauses it, so that time passes only when a test says so. */
async function begin(page: Page) {
  await open(page, everything);
  await page.click('#play-defense');
  await page.click('#run');
  await page.keyboard.press('Escape');
}
const ordered = (page: Page) => page.evaluate(() => (window as any).game.lots.ordered);
/** Fills every port, so that an order waits instead of being taken at once. */
async function fillPorts(page: Page) {
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => (window as any).game.lots.order('silicon'));
    await pass(page, 'game', 0.1);
  }
}

test('Q W E R T order the FOUPs, whatever the language, and leave the keys of the browser alone', async ({ page }) => {
  await begin(page);
  await fillPorts(page);
  await page.keyboard.press('KeyW');
  expect(await ordered(page), 'while paused').toBeNull();
  await page.keyboard.press('Escape');
  for (const [key, kind] of [['Q', 'silicon'], ['W', 'explosive'], ['E', 'ricochet'], ['R', 'sic'], ['T', 'taiko']]) {
    await page.keyboard.press(`Key${key}`);
    expect(await ordered(page), key).toBe(kind);
  }
  await page.keyboard.press('KeyT');
  expect(await ordered(page), 'the same key takes it back').toBeNull();
  // As a Hebrew keyboard sends the W key.
  const send = (more: object) => page.evaluate((more) => void dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: "'", ...more })), more);
  for (const held of ['ctrlKey', 'altKey', 'metaKey', 'repeat']) await send({ [held]: true });
  expect(await ordered(page)).toBeNull();
  await send({});
  expect(await ordered(page)).toBe('explosive');
});

test('a key does nothing for a FOUP that is not unlocked or has run out', async ({ page }) => {
  await open(page, { ram: 0, owned: ['servo1', 'explosive1'] });
  await page.click('#play-defense');
  await page.click('#run');
  await expect(page.locator('#lots')).toBeVisible(); // Keys do nothing before the buttons are drawn.
  await page.keyboard.press('KeyR');
  expect(await ordered(page)).toBeNull();
  await page.keyboard.press('KeyW');
  await expect.poll(() => page.evaluate(() => (window as any).game.lots.stock.explosive)).toBe(0);
  await page.keyboard.press('KeyW');
  expect(await ordered(page)).toBeNull();
});

test('1 to 5 are the weapons, during a wave only', async ({ page }) => {
  await begin(page);
  await page.keyboard.press('Escape');
  const used = () => page.evaluate(() => {
    const { weapons } = (window as any).game;
    return ['laser', 'xray', 'litho', 'cryo', 'killall'].filter((w) => !weapons[w].ready);
  });
  await page.keyboard.press('5');
  expect(await used()).toEqual([]);
  await page.evaluate(() => {
    const g = (window as any).game;
    g.startWave();
    g.zombies.spawn(0.001, 'walker', g.camera.position.clone().set(0, 0, -60));
  });
  await expect(page.locator('#laser')).toBeVisible(); // Keys do nothing before the buttons are drawn.
  for (const [key, id] of [['1', '#laser'], ['2', '#xray']]) {
    await page.keyboard.press(key);
    await expect(page.locator('.weapon[aria-pressed=true]')).toHaveCount(1);
    await expect(page.locator(id)).toHaveAttribute('aria-pressed', 'true');
  }
  await page.keyboard.press('2');
  await expect(page.locator('.weapon[aria-pressed=true]')).toHaveCount(0);
  await page.keyboard.press('4');
  expect(await used()).toEqual(['cryo']);
  await page.keyboard.press('3');
  expect(await used()).toEqual(['litho', 'cryo']);
  await page.keyboard.press('5');
  expect(await used()).toContain('killall');
});

test('on a computer the FOUP buttons stand in a row before the robot, clear of the hint and the weapons', async ({ page }) => {
  await begin(page);
  await page.keyboard.press('Escape');
  for (const [width, height] of [[1920, 1080], [1280, 720], [900, 560]]) {
    await page.setViewportSize({ width, height });
    const lots = await box(page, '#lots'), hint = await box(page, '#hint');
    await expect(page.locator('#lots button:visible')).toHaveCount(5);
    await expect(page.locator('#lots kbd:visible')).toHaveText(['Q', 'W', 'E', 'R', 'T']);
    await expect(page.locator('.weapon kbd:visible')).toHaveText(['1', '2', '3', '4', '5']);
    expect(lots.x + lots.width / 2).toBeCloseTo(width / 2, 0);
    expect(lots.y).toBeGreaterThan(height * 0.7);
    expect(lots.y + lots.height).toBeLessThanOrEqual(height);
    expect(hint.y + hint.height).toBeLessThan(height * 0.3);
    for (const id of ['#laser', '#cryo', '#emo']) { const b = await box(page, id); expect(b.x + b.width, id).toBeLessThan(lots.x); }
    for (const id of ['#xray', '#litho', '#killall', '#lock']) expect((await box(page, id)).x, id).toBeGreaterThan(lots.x + lots.width);
  }
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('the FOUP buttons stay at the top, without the keys', async ({ page }) => {
    await begin(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#lots')).toBeVisible(); // Drawn with the next frame.
    const lots = await box(page, '#lots');
    expect(lots.y + lots.height).toBeLessThan(844 / 2);
    await expect(page.locator('kbd:visible')).toHaveCount(0);
  });
});

for (const [owned, size, label] of [[[], 2 / 3, 'Blanket wafer, 200 mm'], [['servo1', 'wafer1'], 1, 'Blanket wafer, 300 mm'], [['servo1', 'wafer1', 'wafer2'], 1, null]] as const) {
  test(`silicon with ${owned.length} upgrades is ${label ?? 'patterned'}`, async ({ page }) => {
    await open(page, { ram: 0, owned: [...owned] });
    const seen = await page.evaluate(async () => {
      const g = (window as any).game;
      g.startRun();
      const s = g.stations[0];
      for (let i = 0; i < 900 && s.state !== 'load'; i++) {
        g.update(1 / 30);
        for (let k = 0; k < 6; k++) await null;
      }
      const w = s.foup.slots[0].wafer;
      g.startWave();
      // A little too far to the side for others, but not for a wide one.
      g.zombies.spawn(0.001, 'walker', g.camera.position.clone().set(0, 0, -30));
      const at = g.camera.position.clone().set(0, 2, 0), one = g.zombies.walking.at(-1);
      at.x = one.position.x + 1.15 * one.girth + 0.1;
      at.z = one.position.z;
      return { size: w.scale.x, label: w.label, art: !!w.material[0].map, near: !!g.zombies.touching(at, new Set()), wide: !!g.zombies.touching(at, new Set(), 0.25) };
    });
    expect(seen.size).toBeCloseTo(size);
    if (label) expect(seen.label).toBe(label);
    expect(seen.art).toBe(!label);
    expect([seen.near, seen.wide]).toEqual([false, true]);
  });
}
