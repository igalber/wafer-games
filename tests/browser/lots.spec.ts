import type { Page } from '@playwright/test';
import { WEB, type WebNode } from '../../src/balance';
import { expect, open, pass, test } from './game';

const all = (n: WebNode): string[] => [n.id, ...n.next.flatMap(all)];
const everything = { ram: 0, owned: all(WEB) };
const best = (page: Page) => page.locator('#lots .best');
const box = async (page: Page, id: string) => (await page.locator(id).boundingBox())!;
/** Opens Zombie attack with every upgrade and pauses it, so that time passes only when a test says so. */
async function begin(page: Page) {
  await open(page, everything);
  await page.click('#play-defense');
  await page.click('#run');
  await page.keyboard.press('Escape');
}
const startWave = (page: Page, wave: number) => page.evaluate((n) => {
  const g = (window as any).game;
  g.wave = n;
  g.startWave();
}, wave);

test('the best FOUP glows while a port is empty and nothing is ordered, up to wave 10', async ({ page }) => {
  await begin(page);
  await startWave(page, 10);
  await pass(page, 'game', 0.1);
  await expect(best(page)).toHaveCount(1);
  await expect(best(page)).toContainText('SiC');

  // One port takes it at once, and another kind is the best for the next one.
  await page.evaluate(() => (window as any).game.lots.order('sic'));
  await pass(page, 'game', 0.1);
  await expect(best(page)).toHaveCount(1);
  await expect(best(page)).not.toContainText('SiC');

  // Not when every port has a FOUP.
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => (window as any).game.lots.order('silicon'));
    await pass(page, 'game', 0.1);
  }
  await expect(best(page)).toHaveCount(0);

  await page.evaluate(() => (window as any).game.startRun());
  await startWave(page, 11);
  await pass(page, 'game', 0.1);
  await expect(page.locator('#lots')).not.toHaveAttribute('hidden');
  await expect(best(page)).toHaveCount(0);
});

test('Hide tips takes the glow away', async ({ page }) => {
  await begin(page);
  await pass(page, 'game', 0.1);
  await expect(best(page)).toHaveCount(1);
  await page.click('#open-options');
  await page.check('#hide-tips');
  await pass(page, 'game', 0.1);
  await expect(best(page)).toHaveCount(0);
});

test('on a computer the FOUP buttons stand in a row before the robot, clear of the hint and the weapons', async ({ page }) => {
  await begin(page);
  await page.keyboard.press('Escape');
  for (const [width, height] of [[1920, 1080], [1280, 720], [900, 560]]) {
    await page.setViewportSize({ width, height });
    const lots = await box(page, '#lots'), hint = await box(page, '#hint');
    await expect(page.locator('#lots button:visible')).toHaveCount(5);
    expect(lots.x + lots.width / 2).toBeCloseTo(width / 2, 0);
    expect(lots.y).toBeGreaterThan(height * 0.7);
    expect(lots.y + lots.height).toBeLessThanOrEqual(height);
    expect(hint.y + hint.height).toBeLessThan(height * 0.3);
    for (const id of ['#laser', '#cryo']) { const b = await box(page, id); expect(b.x + b.width, id).toBeLessThan(lots.x); }
    for (const id of ['#xray', '#litho', '#killall']) expect((await box(page, id)).x, id).toBeGreaterThan(lots.x + lots.width);
  }
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('the FOUP buttons stay at the top, and the best one glows too', async ({ page }) => {
    await begin(page);
    await pass(page, 'game', 0.1);
    await expect(best(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    const lots = await box(page, '#lots');
    expect(lots.y + lots.height).toBeLessThan(844 / 2);
  });
});
