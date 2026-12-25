import { expect, loaded, open, test } from './game';

const progress = (page: import('@playwright/test').Page) => page.evaluate(() => {
  const { progress } = (window as any).game;
  return { ram: progress.ram as number, count: progress.count as number };
});

test('an upgrade from before the web was rearranged stays, and shows with the way to it, and unknown ones are dropped', async ({ page }) => {
  await open(page, { ram: 10, owned: ['servo1', 'cryo1', 'litho1', 'nonsense9'] });
  expect(await progress(page)).toEqual({ ram: 10, count: 3 });
  await page.click('#play-defense');
  await expect(page.locator('#world button[data-state=owned]')).toHaveCount(3);
  await expect(page.locator('#world button[aria-label^="Target lock:"]')).toBeAttached(); // Between the two.
});

test('damaged storage starts afresh', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('wafer-games.progress', '{oops'));
  await open(page);
  expect(await progress(page)).toEqual({ ram: 0, count: 0 });
});

/* ---------- The storeroom ---------- */

const saved = (page: import('@playwright/test').Page) => page.evaluate(() => JSON.parse(localStorage['wafer-games.progress']));

test('the sliders of the storeroom go up to the quota, and what is bought stays', async ({ page }) => {
  await open(page, { ram: 1000, owned: ['servo1', 'explosive1', 'laser1', 'power1'] });
  await page.click('#play-defense');
  await expect(page.locator('#open-stock')).toBeHidden(); // It stands next to the web.
  await expect(page.locator('#shelf')).toBeVisible();
  const foup = page.locator('#stock-list [data-id=explosive]'), power = page.locator('#stock-list [data-id=laser]');
  await expect(page.locator('#stock-list li')).toHaveCount(2); // Only what is unlocked.
  expect(await page.evaluate(() => (window as any).game.progress.stock('explosive'))).toBe(1); // The first one is free.
  await expect(foup.locator('.owned')).toHaveText('1 of 5');
  await expect(foup.locator('input')).toHaveValue('2'); // One more, so that one click buys one.
  await foup.locator('button').click();
  expect((await progress(page)).ram).toBe(910);
  await foup.locator('input').fill('0');
  await expect(foup.locator('input')).toHaveValue('2'); // Never below what there is.
  await expect(foup.locator('button')).toBeDisabled();
  await foup.locator('input').press('End');
  await expect(foup.locator('button')).toHaveText('+3270 GB');
  await foup.locator('button').click();
  await expect(foup.locator('.owned')).toHaveText('5 of 5');
  await expect(foup.locator('button')).toHaveText('Full');
  await expect(foup.locator('input')).toBeDisabled();
  await power.locator('input').press('End'); // 9 more would be 630 GB, all but 10 of what is left.
  await power.locator('button').click();
  await expect(power.locator('.owned')).toHaveText('10 of 10');
  await expect(power.locator('button:enabled')).toHaveCount(0);
  await expect(page.locator('#tree-ram')).toHaveText('10 GB');
  expect(await saved(page)).toMatchObject({ ram: 10, stock: { explosive: 4, laser: 9 } });
  await page.reload();
  await loaded(page);
  expect(await page.evaluate(() => { const { progress: p } = (window as any).game; return [p.stock('explosive'), p.stock('laser'), p.stock('xray'), p.lifetime]; })).toEqual([5, 10, 0, 10 + 8 + 32 + 64 + 48 + 4 * 90 + 9 * 70]);
});

test('the slider stops where the RAM ends, and formulas keep their small letters', async ({ page }) => {
  await open(page, { ram: 300, owned: ['servo1', 'laser1', 'cryo1', 'explosive1', 'ricochet1'] });
  await page.click('#play-defense');
  const cold = page.locator('#stock-list [data-id=cryo]');
  await cold.locator('input').press('End');
  await expect(cold.locator('input')).toHaveValue('4');
  await expect(cold.locator('button')).toHaveText('+3270 GB');
  await expect(cold.locator('b sub')).toHaveText('2');
  await expect(page.locator('#stock-list .formula')).toHaveText(['GaN', 'AlTiC', 'LN2']);
  // The font of the titles has only capitals.
  for (const f of await page.locator('#stock-list .formula').all()) expect(await f.evaluate((e) => getComputedStyle(e).fontFamily)).toContain('Rubik');
});

test('without a special wafer or weapon there is no storeroom', async ({ page }) => {
  await open(page, { ram: 10, owned: ['servo1', 'port1'] });
  await page.click('#play-defense');
  await expect(page.locator('#open-stock')).toBeHidden();
  await expect(page.locator('#shelf')).toBeHidden();
});

test('on a small screen the storeroom is a dialog, and moves next to the web when there is room', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { ram: 100, owned: ['servo1', 'explosive1'] });
  await page.click('#play-defense');
  await expect(page.locator('#shelf')).toBeHidden();
  await page.click('#open-stock');
  await page.click('#stock [data-id=explosive] button');
  await expect(page.locator('#stock-ram')).toHaveText('10 GB left');
  await page.keyboard.press('Escape');
  await expect(page.locator('#stock')).toBeHidden();
  await expect(page.locator('#menu')).toBeHidden();
  await page.click('#open-stock');
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator('#stock')).toBeHidden();
  await expect(page.locator('#shelf [data-id=explosive] .owned')).toHaveText('2 of 5');
});

/* ---------- The offer of a fresh start ---------- */

const OLD = ['servo1', 'port1', 'port2', 'port3', 'hoist1', 'hoist2', 'auto1', 'servo2', 'servo3', 'toss1', 'toss2', 'align1', 'yield1', 'arm1', 'curtain1', 'ionizer1', 'bar1', 'explosive1', 'blast1', 'blast2', 'explosive2', 'ricochet1', 'ricochet2', 'laser1', 'laser2', 'cryo1', 'xray1', 'litho1'];

test('a player with half of the old upgrades is asked once, and may keep everything', async ({ page }) => {
  await open(page, { ram: 70, owned: OLD, stock: undefined });
  await expect(page.locator('#fresh')).toBeHidden(); // Not behind the menu.
  await page.click('#play-defense');
  await expect(page.locator('#fresh')).toBeVisible();
  await page.keyboard.press('Escape'); // Later.
  await page.reload();
  await loaded(page);
  await page.click('#play-defense');
  await page.click('#fresh-no');
  await expect(page.locator('#fresh')).toBeHidden();
  expect(await progress(page)).toEqual({ ram: 70, count: 28 });
  await page.reload();
  await loaded(page);
  await page.click('#play-defense');
  await expect(page.locator('#tree')).toBeVisible();
  await expect(page.locator('#fresh')).toBeHidden();
});

test('nobody else is asked: not with fewer upgrades, nor with those bought since', async ({ page }) => {
  await open(page, { ram: 1000, owned: OLD.slice(0, -1), stock: undefined });
  await page.evaluate(() => (window as any).game.progress.restock('explosive', 1));
  await page.reload();
  await loaded(page);
  await page.click('#play-defense');
  await page.click('#buy');
  await page.reload();
  await loaded(page);
  expect((await progress(page)).count).toBe(28);
  await page.click('#play-defense');
  await expect(page.locator('#tree')).toBeVisible();
  await expect(page.locator('#fresh')).toBeHidden();
});

test('a fresh start leaves the achievements and adds one, and everything else is as for a new player', async ({ page }) => {
  await page.addInitScript((owned) => {
    if (sessionStorage.given) return; // The reload keeps what the game left.
    sessionStorage.given = '1';
    const give = { achievements: '{"done":["first"],"bonks":7}', 'best-score': '5000', best: '40', progress: JSON.stringify({ ram: 70, owned }) };
    for (const [k, v] of Object.entries(give)) localStorage[`wafer-games.${k}`] = v;
  }, OLD);
  await open(page);
  await page.click('#play-defense');
  await Promise.all([page.waitForEvent('load'), page.click('#fresh-yes')]);
  await loaded(page);
  const kept = await page.evaluate(() => ({ badges: JSON.parse(localStorage['wafer-games.achievements']).done, score: localStorage['wafer-games.best-score'], best: localStorage['wafer-games.best'] }));
  expect(kept.badges).toEqual(expect.arrayContaining(['first', 'early']));
  expect([kept.score, kept.best]).toEqual([undefined, undefined]);
  expect(await progress(page)).toEqual({ ram: 0, count: 0 });
  await page.click('#play-defense');
  await expect(page.locator('#tree')).toBeHidden(); // As in a very first run.
});
