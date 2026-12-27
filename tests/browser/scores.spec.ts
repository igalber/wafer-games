import type { Page } from '@playwright/test';
import { expect, loaded, open, pass, play, state, test } from './game';

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('wafer-games.scores-2') ?? 'null'));
const rows = (page: Page, table: string) => page.locator(`#scores table[aria-label="${table}"] tbody tr`);
/** Plays a run from this wave on without a throw, until a zombie arrives. */
const lose = (page: Page, wave: number) => page.evaluate(async (wave) => {
  const g = (window as any).game;
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 3000 && !done(); i++) {
      g.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
  };
  g.startRun();
  g.wave = wave;
  g.startWave();
  await until(() => g.state.phase === 'over');
}, wave);

test('finished runs are all kept and listed newest first, and left ones are not', async ({ page }) => {
  await open(page);
  await page.click('#open-scores');
  await expect(page.locator('#scores-best')).toContainText('No finished run yet');
  await page.keyboard.press('Escape');
  await expect(page.locator('#scores')).toBeHidden();
  await expect(page.locator('#menu')).toBeVisible();

  await page.click('#play-defense'); // Without the upgrades, as nothing has been earned yet.
  await play(page, 'game', '#over', 900);
  const first = await state(page);
  await lose(page, 3); // Without a single kill: no high score, but a finished run.
  await page.evaluate(() => { (window as any).game.startRun(); (window as any).game.startWave(); });
  await page.click('#pause');
  await page.click('#play-olympics'); // Leaves the third run.

  await page.reload();
  await loaded(page);
  expect((await saved(page)).runs).toMatchObject([
    { score: first.score, wave: first.wave, kills: first.kills, ram: first.earned, upgrades: 0 },
    { score: 0, wave: 3, kills: 0 },
  ]);
  await page.click('#open-scores');
  await expect(rows(page, 'Zombie attack')).toHaveCount(1);
  await expect(rows(page, 'Zombie attack').first().locator('td').nth(1)).toHaveText(String(first.score));
  await expect(page.locator('#scores-runs')).toBeHidden();

  await page.click('#tab-runs');
  await expect(page.locator('#scores-best')).toBeHidden();
  await expect(rows(page, 'Finished zombie runs')).toHaveCount(2);
  await expect(rows(page, 'Finished zombie runs').first().locator('td').nth(1)).toHaveText('3');
  await expect(rows(page, 'Finished zombie runs').last().locator('td').last()).toHaveText(String(first.score));
  await page.click('#tab-best');
  await expect(page.locator('#scores-best')).toBeVisible();
});

test('the tabs stay where they are, however long the list is', async ({ page }) => {
  await page.route('**/api/board*', (route) => route.fulfill({ json: { defense: [], olympics: [] } }));
  await page.addInitScript(() => {
    const runs = Array.from({ length: 40 }, (_, i) => ({ at: i + 1, score: 0, wave: 1, kills: 0, ram: 0, upgrades: 0 }));
    localStorage['wafer-games.scores-2'] = JSON.stringify({ runs, throws: [], streaks: [] });
  });
  await open(page);
  for (const [width, height] of [[1280, 720], [390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await page.click('#open-scores');
    const tops = [], heights = [];
    for (const tab of ['#tab-best', '#tab-runs', '#tab-world']) {
      await page.click(tab);
      tops.push((await page.locator(tab).boundingBox())!.y);
      const { y, height: h } = (await page.locator('#scores').boundingBox())!;
      heights.push(h);
      expect(y).toBeGreaterThanOrEqual(12);
      expect(y + h).toBeLessThanOrEqual(height - 11);
    }
    expect(new Set(tops.map(Math.round)).size, `${width}x${height}: ${tops}`).toBe(1);
    if (height > 400) expect(new Set(heights).size).toBeGreaterThan(1); // Otherwise this shows nothing.
    await page.click('#scores-close');
  }
});

test('throws and streaks enter the high scores, best first', async ({ page }) => {
  await open(page);
  await page.click('#play-olympics');
  await play(page, 'olympics', '#lot', 300);
  const { throws } = await saved(page);
  const values = throws.map((t: { value: number }) => t.value);
  expect(values.length).toBeGreaterThan(1);
  expect(values).toEqual([...values].sort((a, b) => b - a));
  expect(values[0]).toBe(await page.evaluate(() => Number(localStorage.getItem('wafer-games.best'))));

  await page.click('#pause');
  await page.click('#play-practice');
  await pass(page, 'practice', 3);
  const best = await page.evaluate(async () => {
    const g = (window as any).practice;
    for (let i = 0; i < 6000 && g.state.best < 2; i++) {
      if (i % 10 === 0) g.autoStep();
      g.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
    return g.state.best as number;
  });
  expect(best).toBeGreaterThanOrEqual(2);
  // A growing streak is one entry, not one for every hit.
  const streaks = (await saved(page)).streaks.map((s: { value: number }) => s.value);
  expect(streaks[0]).toBe(best);
  expect(streaks.filter((v: number) => v === best - 1).length).toBeLessThanOrEqual(1);
  const { closed } = await page.evaluate(() => (window as any).practice.state);
  expect(streaks.reduce((a: number, b: number) => a + b, 0)).toBeLessThanOrEqual(closed);
});

test('only the ten best throws are kept', async ({ page }) => {
  const throws = Array.from({ length: 10 }, (_, i) => ({ at: i + 1, value: 0.001 * (i + 1) }));
  await page.addInitScript((s) => { localStorage['wafer-games.scores-2'] ??= s; }, JSON.stringify({ throws }));
  await open(page);
  await page.click('#play-olympics');
  await play(page, 'olympics', '#lot', 300);
  const kept = (await saved(page)).throws;
  expect(kept).toHaveLength(10);
  expect(kept[0].value).toBeGreaterThan(5);
  expect(kept.map((t: { value: number }) => t.value)).not.toContain(0.001);
});

test('bests from before the list are in it, and damaged storage does no harm', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('wafer-games.best-score-2', '500');
    localStorage.setItem('wafer-games.best', '21.34');
    localStorage.setItem('wafer-games.best-streak', '6');
    localStorage.setItem('wafer-games.scores-2', '{oops');
  });
  await open(page);
  await page.click('#open-scores');
  await expect(rows(page, 'Zombie attack')).toHaveText(['1500–Earlier']);
  await expect(rows(page, 'Olympics')).toHaveText(['121.3 mEarlier']);
  await expect(rows(page, 'Practice')).toHaveText(['16Earlier']);
  await page.click('#tab-runs');
  await expect(page.locator('#scores-runs')).toContainText('No finished run yet');
});
