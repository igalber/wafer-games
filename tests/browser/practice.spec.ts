import type { Page } from '@playwright/test';
import { WEB, type WebNode } from '../../src/balance';
import { expect, open, pass, test } from './game';

const all = (n: WebNode): string[] => [n.id, ...n.next.flatMap(all)];
const practice = (page: Page) => page.evaluate(() => (window as any).practice.state as { thrown: number; closed: number; streak: number; best: number; loaded: number });

test('dummy wafers close error messages, and a miss ends the streak', { tag: '@critical' }, async ({ page }) => {
  await open(page);
  await page.click('#play-practice');
  await pass(page, 'practice', 3);
  // Plays until a few throws have landed. The space bar aims by itself.
  await page.evaluate(async () => {
    const g = (window as any).practice;
    for (let i = 0; i < 3000 && g.state.thrown < 4; i++) {
      if (i % 10 === 0) g.autoStep();
      g.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
  });
  const hit = await practice(page);
  expect(hit.closed).toBeGreaterThan(0);
  expect(hit.best).toBeGreaterThan(0);
  expect(await page.evaluate(() => Number(localStorage.getItem('wafer-games.best-streak')))).toBe(hit.best);

  // With the messages out of the way, the next throw has to miss.
  await page.evaluate(async () => {
    const g = (window as any).practice;
    const thrown = g.state.thrown;
    for (let i = 0; i < 1500 && g.state.thrown === thrown; i++) {
      if (i % 10 === 0) g.autoStep();
      g.update(1 / 30);
      for (const d of g.dialogs.open) d.struck = () => false;
      for (let k = 0; k < 8; k++) await null;
    }
  });
  expect((await practice(page)).streak).toBe(0);
});

test('robot and port upgrades count in every mode, weapons and special wafers only against zombies', async ({ page }) => {
  await open(page, { ram: 0, owned: all(WEB) });
  for (const mode of ['olympics', 'practice'] as const) {
    await page.click(`#play-${mode}`);
    await pass(page, mode, 8);
    const seen = await page.evaluate((mode) => {
      const g = (window as any)[mode];
      return {
        ports: g.stations.length,
        dual: g.robot.dual,
        open: g.stations.every((s: any) => s.state === 'open'), // Automatic loading.
        special: g.stations.flatMap((s: any) => s.foup.slots).some((s: any) => s.wafer?.kind),
      };
    }, mode);
    expect(seen, mode).toEqual({ ports: 4, dual: true, open: true, special: false });
    for (const id of ['laser', 'xray', 'litho', 'cryo', 'killall', 'lots']) await expect(page.locator(`#${id}`), `${id} in ${mode}`).toBeHidden();
    await page.click('#pause');
  }
});
