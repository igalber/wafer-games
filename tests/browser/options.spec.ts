import type { Page } from '@playwright/test';
import { expect, framing, loaded, open, pass, state, test } from './game';

const save = (page: Page, items: Record<string, unknown>) => page.evaluate((all) => {
  for (const [key, value] of Object.entries(all)) localStorage[`wafer-games.${key}`] = typeof value === 'string' ? value : JSON.stringify(value);
}, items);
const saved = (page: Page, key: string) => page.evaluate((k) => localStorage[`wafer-games.${k}`] as string | undefined, key);
async function enter(page: Page, code: string) {
  await page.fill('#code', code);
  await page.press('#code', 'Enter');
}

test('the volume is kept, and changing it ends the silence', async ({ page }) => {
  await open(page);
  await page.click('#mute');
  await page.click('#open-options');
  await expect(page.locator('#volume-level')).toHaveText('100%');
  await page.fill('#volume', '40');
  await expect(page.locator('#volume-level')).toHaveText('40%');
  await expect(page.locator('#mute')).toHaveText('Mute');
  await page.reload();
  await loaded(page);
  await page.click('#open-options');
  await expect(page.locator('#volume')).toHaveValue('40');
  await page.fill('#volume', '0');
  await expect(page.locator('#volume-level')).toHaveText('Off');
  await page.keyboard.press('Escape');
  await expect(page.locator('#options')).toBeHidden();
  await expect(page.locator('#menu')).toBeVisible();
});

test('the game stays muted after a reload, until the sound is turned on again', async ({ page }) => {
  await open(page);
  const mute = page.locator('#mute');
  await mute.click();
  await page.reload();
  await loaded(page);
  await expect(mute).toHaveText('Unmute');
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await mute.click();
  await page.reload();
  await loaded(page);
  await expect(mute).toHaveText('Mute');
  await mute.click();
  await page.click('#open-options');
  await page.fill('#volume', '40'); // Whoever sets the volume wants to hear something.
  await page.reload();
  await loaded(page);
  await expect(mute).toHaveText('Mute');
});

test('the tips can be hidden in every mode, and stay hidden after a reload', async ({ page }) => {
  await open(page);
  const hint = page.locator('#hint');
  await page.click('#play-practice');
  await expect(hint).toBeVisible();
  await page.click('#pause');
  await page.click('#open-options');
  await page.check('#hide-tips');
  await page.reload();
  await loaded(page);
  for (const mode of ['defense', 'olympics', 'practice']) {
    await page.click(`#play-${mode}`);
    await expect(hint).toHaveText('Tap the FOUP to load it');
    await expect(hint).toBeHidden();
    await page.click('#pause');
  }
  await page.click('#open-options');
  await page.uncheck('#hide-tips');
  await page.click('#options-close');
  await page.click('#resume');
  await expect(hint).toBeVisible();
});

// Practice on an upright phone.
async function practiseUpright(page: Page, owned: string[]) {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { ram: 0, owned });
  await page.click('#play-practice');
}

async function chooseCamera(page: Page, name: string) {
  await page.click('#pause');
  await page.click('#open-options');
  await page.locator('.picks label', { hasText: name }).click();
  await page.click('#options-close');
  await page.click('#resume');
}

test('a computer is not offered the cameras for phones', async ({ page }) => {
  await open(page);
  await page.click('#open-options');
  await expect(page.locator('#hide-tips')).toBeVisible();
  await expect(page.locator('#options fieldset')).toBeHidden();
  // Not even in a window as narrow as a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#hide-tips')).toBeVisible();
  await expect(page.locator('#options fieldset')).toBeHidden();
});

test.describe('cameras on a touch device', () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const owned of [[], ['servo1', 'port1']]) {
    test(`each camera keeps the ports in view on an upright screen, with ${owned.length ? 'upgrades' : 'no upgrades'}`, async ({ page }) => {
      await practiseUpright(page, owned);
      const seen = new Set<string>();
      for (const name of ['Auto', 'Overview', 'Tactical', 'Shoulder', 'Dynamic']) {
        await chooseCamera(page, name);
        await pass(page, 'practice', 0.1);
        const f = await framing(page, 'practice');
        expect(f.left, name).toBeGreaterThanOrEqual(0);
        expect(f.right, name).toBeLessThanOrEqual(390);
        expect(f.low, name).toBeLessThan(844 - 60);
        expect(f.far, name).toBeGreaterThan(60);
        expect(f.far, name).toBeLessThan(170);
        seen.add(JSON.stringify(f));
      }
      expect(seen.size).toBe(4); // Dynamic is the overview until a wafer is aimed.
    });
  }

  test('the Dynamic camera dives in with the wafer, and comes back without it', async ({ page }) => {
    await practiseUpright(page, ['servo1', 'port1']);
    await chooseCamera(page, 'Dynamic');
    await pass(page, 'practice', 0.1);
    const height = () => page.evaluate(() => (window as any).practice.camera.position.y as number);
    const above = await height();
    const step = () => page.evaluate(() => (window as any).practice.autoStep());
    for (let i = 0; i < 20 && await page.evaluate(() => (window as any).practice.state.loaded) < 0; i++) {
      await step();
      await pass(page, 'practice', 1);
    }
    await pass(page, 'practice', 2);
    expect(await height()).toBeLessThan(above - 4);
  });

  test('the chosen camera holds in Zombie attack after a reload, and wide screens and Olympics have their own', async ({ page }) => {
    await practiseUpright(page, ['servo1', 'port1']);
    await chooseCamera(page, 'Dynamic');
    await page.reload();
    await loaded(page);
    await page.click('#play-defense');
    await expect(page.locator('body')).toHaveClass(/slim/);
    const fov = () => page.evaluate(() => (window as any).game.camera.fov as number);
    expect(await fov()).not.toBe(68);
    await page.click('#pause');
    await page.click('#play-olympics');
    await expect(page.locator('body')).not.toHaveClass(/slim/);
    expect(await fov()).toBe(68);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.click('#pause');
    await page.click('#play-defense');
    await expect(page.locator('body')).not.toHaveClass(/slim/);
    expect(await fov()).toBe(50);
  });
});

test('a cheat code unlocks every upgrade, and nothing that is reached with it counts', async ({ page }) => {
  await open(page, { ram: 5, owned: ['servo1'] });
  await page.click('#play-defense');
  await page.click('#pause');
  await page.click('#open-options');
  await enter(page, 'iddqd');
  await expect(page.locator('#code-status')).toHaveText('Error: code not exists.');
  await expect(page.locator('#cheat')).toBeHidden();
  await enter(page, ' test upgrades ');
  await expect(page.locator('#cheat')).toContainText('every upgrade is unlocked');
  await page.click('#options-close');
  await expect(page.locator('#resume')).toBeHidden(); // The run with other upgrades is over.
  await expect(page.locator('#badge-count')).toHaveText('locked');

  // It is still on after a reload, and the robot has everything.
  await page.reload();
  await loaded(page);
  await page.click('#play-defense');
  await expect(page.locator('#tree-count')).toHaveText('Cheating: all unlocked');
  await expect(page.locator('#world button[data-state=owned]')).toHaveCount(await page.evaluate(() => document.querySelectorAll('#world button').length));
  await page.click('#run');
  await pass(page, 'game', 0.1);
  await expect(page.locator('#killall')).toBeVisible();
  expect(await page.evaluate(() => (window as any).game.stations.length)).toBe(4);

  // Kill All on a crowd would earn an achievement, RAM and a best score; then the run is lost.
  await page.evaluate(async () => {
    const g = (window as any).game;
    const pass = async (seconds: number, until = () => false) => {
      for (let t = 0; t < seconds && !until(); t += 1 / 30) {
        g.update(1 / 30);
        for (let k = 0; k < 8; k++) await null;
      }
    };
    g.wave = 5;
    g.startWave();
    await pass(6);
    g.fire('killall');
    await pass(2);
    await pass(200, () => g.state.phase === 'over');
    await pass(3);
  });
  const end = await state(page);
  expect(end).toMatchObject({ phase: 'over' });
  expect(end.kills).toBeGreaterThan(0);
  expect(end.earned).toBeGreaterThan(0);
  await expect(page.locator('#over-ram')).toHaveText('Cheating, so nothing was saved');
  await expect(page.locator('#over-text')).toContainText(`Score: ${end.score}`);
  await expect(page.locator('.toast')).toHaveCount(0);
  expect(JSON.parse((await saved(page, 'progress-2'))!)).toEqual({ ram: 5, owned: ['servo1'], stock: {} });
  expect(await saved(page, 'best-score-2')).toBeUndefined();
  expect(await saved(page, 'achievements-2')).toBeUndefined();
  expect(await saved(page, 'scores-2')).toBeUndefined();

  await page.click('#pause');
  await page.click('#open-badges');
  await expect(page.locator('#badges-locked')).toBeVisible();
  await page.click('#badges-close');
  await page.click('#open-options');
  await page.click('#cheat-off');
  await expect(page.locator('#cheat')).toBeHidden();
  await page.click('#options-close');
  await expect(page.locator('#badge-count')).toContainText('0 of');
  await page.click('#play-defense');
  await expect(page.locator('#tree-count')).toContainText('1 of');
});

test('cheats add up: a later first wave, and a robot that zombies cannot stop', async ({ page }) => {
  await open(page, { ram: 5, owned: ['servo1'] });
  await page.click('#open-options');
  for (const code of ['test wave20', 'test immortal', 'test wave10']) {
    await enter(page, code);
    await expect(page.locator('#code')).toHaveValue('');
  }
  await expect(page.locator('#cheat-list')).toHaveText('zombies cannot stop the robot, runs start at wave 10.');
  await page.click('#options-close');
  await page.click('#play-defense');
  await expect(page.locator('#tree-count')).toContainText('1 of'); // The upgrades are the real ones.
  await page.click('#run');
  await expect(page.locator('#wave')).toHaveText('10');
  await page.evaluate(() => (window as any).game.startWave());
  expect((await state(page)).phase).toBe('wave');
  // Nobody throws anything, and still the wave with its boss is over in the end.
  for (let i = 0; i < 20 && (await state(page)).phase !== 'over' && await page.locator('#wave').textContent() === '10'; i++) await pass(page, 'game', 20);
  await expect(page.locator('#wave')).toHaveText('11');
  expect(JSON.parse((await saved(page, 'progress-2'))!)).toEqual({ ram: 5, owned: ['servo1'], stock: {} });

  await page.click('#pause');
  await page.click('#open-options');
  await page.click('#cheat-off');
  await page.click('#options-close');
  await page.click('#play-defense');
  await page.click('#run');
  await expect(page.locator('#wave')).toHaveText('1');
});

test('records of Olympics and Practice are locked while cheating', async ({ page }) => {
  await open(page);
  await save(page, { cheat: 'wave10' });
  await page.reload();
  await loaded(page);
  await page.click('#play-olympics');
  await page.evaluate(async () => {
    const o = (window as any).olympics;
    for (let i = 0; i < 6000 && o.state.state !== 'done'; i++) {
      if (o.state.state === 'port' && i % 6 === 0) o.autoStep();
      if (o.state.state === 'held') void o.toss(0.6, 0.75, 0);
      o.crew.working.forEach((p: any) => { p.root.position.x = 100; });
      o.update(1 / 30);
      for (let k = 0; k < 8; k++) await null;
    }
  });
  await expect(page.locator('#lot-text')).toContainText('Longest throw');
  await page.click('#pause');
  await page.click('#play-practice');
  for (let i = 0; i < 14; i++) {
    await page.evaluate(() => (window as any).practice.autoStep());
    await pass(page, 'practice', 1.5);
  }
  expect((await page.evaluate(() => (window as any).practice.state)).closed).toBeGreaterThan(0);
  for (const key of ['best', 'best-streak', 'achievements-2', 'scores-2']) expect(await saved(page, key), key).toBeUndefined();
});

test('starting over erases what was reached, after a question, and keeps the options', async ({ page }) => {
  await open(page);
  await save(page, {
    progress: { ram: 70, owned: ['laser1'] }, 'progress-2': { ram: 300, owned: ['servo1'] }, 'achievements-2': { done: ['first'], bonks: 7 }, cheat: 'upgrades',
    'best-score-2': '900', best: '41.5', 'best-streak': '6', 'scores-2': { runs: [{ at: 1, score: 900, wave: 4, kills: 7, ram: 9, upgrades: 1 }] }, options: { volume: 0.5, hideTips: true, camera: 'tactical' },
  });
  await page.reload();
  await loaded(page);
  await page.click('#open-options');
  await page.click('#reset');
  await expect(page.locator('#reset-text span').last()).toBeHidden(); // Only synced devices keep a backup.
  await page.click('#reset-no');
  await expect(page.locator('#reset')).toBeVisible();
  expect(await saved(page, 'best-score-2')).toBe('900');
  await page.click('#reset');
  await Promise.all([page.waitForEvent('load'), page.click('#reset-yes')]);
  await loaded(page);
  for (const id of ['#menu-score', '#menu-streak']) await expect(page.locator(id)).toHaveText(/ 0$/);
  await expect(page.locator('#menu-far')).toHaveText('Best 0.0 m');
  await expect(page.locator('#badge-count')).toContainText('0 of');
  for (const key of ['progress', 'progress-2', 'cheat', 'achievements-2', 'best-score-2', 'best', 'best-streak', 'scores-2']) expect(await saved(page, key), key).toBeUndefined();
  await page.click('#open-options');
  await expect(page.locator('#volume')).toHaveValue('50');
  await expect(page.locator('#hide-tips')).toBeChecked();
  await expect(page.locator('[name=camera]:checked')).toHaveValue('tactical');
  await page.click('#options-close');
  await page.click('#play-defense');
  await expect(page.locator('#tree')).toBeHidden(); // As for a new player.
});

test('damaged options fall back to the defaults', async ({ page }) => {
  await open(page);
  await save(page, { options: { volume: 'loud', hideTips: 1, camera: 'toString' } });
  await page.reload();
  await loaded(page);
  await page.click('#open-options');
  await expect(page.locator('#volume')).toHaveValue('100');
  await expect(page.locator('#hide-tips')).not.toBeChecked();
  await expect(page.locator('[name=camera]:checked')).toHaveValue('auto');
});
