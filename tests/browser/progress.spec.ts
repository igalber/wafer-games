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
  await page.addInitScript(() => localStorage.setItem('wafer-games.progress-2', '{oops'));
  await open(page);
  expect(await progress(page)).toEqual({ ram: 0, count: 0 });
});

/* ---------- The storeroom ---------- */

const saved = (page: import('@playwright/test').Page) => page.evaluate(() => JSON.parse(localStorage['wafer-games.progress-2']));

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

test('a double click in the storeroom buys once, and the next click buys again', async ({ page }) => {
  await open(page, { ram: 1000, owned: ['servo1', 'explosive1', 'laser1', 'power1'] });
  await page.click('#play-defense');
  const foup = page.locator('#stock-list [data-id=explosive]'), power = page.locator('#stock-list [data-id=laser]');
  await foup.locator('input').fill('3');
  await foup.locator('button').dblclick();
  await expect(foup.locator('.owned')).toHaveText('3 of 5');
  // Whoever has moved the slider means it, however soon.
  await foup.locator('input').press('End');
  await foup.locator('button').click();
  await expect(foup.locator('.owned')).toHaveText('5 of 5');
  await power.locator('button').click();
  await page.waitForTimeout(450);
  await power.locator('button').click();
  await expect(power.locator('.owned')).toHaveText('3 of 10');
  expect((await progress(page)).ram).toBe(1000 - 4 * 90 - 2 * 70);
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

/* ---------- The fresh start ---------- */

const OLD = ['servo1', 'port1', 'port2', 'port3', 'hoist1', 'hoist2', 'hoist3', 'hoist4', 'hoist5', 'auto1', 'auto2', 'servo2', 'servo3', 'servo4', 'servo5', 'servo6', 'toss1', 'toss2', 'toss3', 'toss4', 'align1', 'align2', 'align3',
  'yield1', 'yield2', 'yield3', 'arm1', 'curtain1', 'ionizer1', 'bar1', 'mat1', 'explosive1', 'blast1', 'blast2', 'explosive2', 'explosive3', 'ricochet1', 'ricochet2', 'laser1', 'laser2', 'laser3', 'cryo1', 'cryo2', 'xray1'];

for (const [count, got, praise] of [[0, ['z-max'], ''], [11, ['z-max'], ''], [12, ['z-max'], ''], [16, ['z-max'], ''], [17, ['early', 'z-max'], 'Early Adopter award for beating 30%'], [44, ['cog', 'early', 'z-max'], 'Cog of the Month Award for beating 80%']] as const) {
  test(`with the fresh start a player with ${count} upgrades starts Zombie attack from scratch, and keeps the rest`, async ({ page }) => {
    await page.addInitScript((owned) => {
      if (sessionStorage.given) return; // The reload keeps what the game left.
      sessionStorage.given = '1';
      localStorage.clear();
      const give = {
        achievements: '{"done":["first","fly","z-max"],"bonks":7}', 'best-score': '5000', best: '20', 'best-streak': '4', scores: '{"runs":[{"at":4,"score":5000,"wave":9,"kills":90,"ram":70,"upgrades":3}],"throws":[{"at":5,"value":20}]}', progress: JSON.stringify({ ram: 70, owned }), options: JSON.stringify({ volume: 0.4, board: 'k'.repeat(22), times: { board: 5 } }),
        board: JSON.stringify({ key: 'k'.repeat(22), profile: '', sent: { defense: [2900, 5000], olympics: [2900, 20] }, waiting: { defense: { ticket: 'x', entry: [1, 1, 1] } }, into: '' }),
      };
      for (const [k, v] of Object.entries(give)) localStorage[`wafer-games.${k}`] = v;
    }, OLD.slice(0, count));
    await page.route('**/api/board', (route) => route.fulfill({ status: 204 }));
    await open(page);
    const small = count <= 11; // 20% of 55.
    await expect(page.locator('#fresh')).toBeVisible({ visible: !small });
    await expect(page.locator('#fresh-note')).toBeVisible({ visible: small });
    const award = page.locator('#fresh-award');
    if (praise) await expect(award).toHaveText(`Congratz! You just scored the ${praise} of the upgrades of the first release.`);
    else await expect(award).toBeHidden();
    expect(await progress(page)).toEqual({ ram: 0, count: 0 });
    const kept = () => page.evaluate(() => {
      const read = (k: string) => JSON.parse(localStorage[`wafer-games.${k}`] ?? 'null');
      return { done: read('achievements-2').done.sort(), records: ['best-score-2', 'best', 'best-streak', 'scores-2'].map(read), volume: read('options').volume, sent: read('board-2').sent, waiting: read('board-2').waiting };
    });
    // Nothing better could be sent to the new World board while it remembers the old result.
    expect(await kept()).toEqual({ done: got, records: [null, 20, 4, { runs: [], throws: [{ at: 5, value: 20 }] }], volume: 0.4, sent: { olympics: [2900, 20] }, waiting: {} });
    // The old save stays as it was, as a backup.
    const old = () => page.evaluate(() => ['progress', 'achievements', 'best-score', 'scores', 'board'].map((k) => localStorage[`wafer-games.${k}`]));
    const backup = await old();
    expect(JSON.parse(backup[0])).toEqual({ ram: 70, owned: OLD.slice(0, count) });
    expect(JSON.parse(backup[1]).bonks).toBe(7);
    await page.reload(); // The dialog comes back until it has been closed, and the note does not.
    await loaded(page);
    await expect(page.locator('#fresh')).toBeVisible({ visible: !small });
    await expect(page.locator('#fresh-note')).toBeHidden();
    if (!small) await page.click('#fresh-close');
    await page.click('#play-defense');
    await expect(page.locator('#tree')).toBeHidden(); // As in a very first run.
    await page.evaluate(() => (window as any).game.progress.earn(50));
    expect(await old()).toEqual(backup);
    // A tab with the old version is still open, and earns something there.
    await page.evaluate(() => { localStorage['wafer-games.progress'] = '{"ram":999,"owned":["servo1"]}'; });
    await page.reload();
    await loaded(page);
    await expect(page.locator('#fresh')).toBeHidden();
    expect((await progress(page)).ram).toBe(50); // Only once.
  });
}

test('a new player hears nothing of a fresh start', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('wafer-games.fresh-start'));
  await open(page);
  await expect(page.locator('#fresh')).toBeHidden();
  await expect(page.locator('#fresh-note')).toBeHidden();
  expect(await page.evaluate(() => localStorage['wafer-games.fresh-start'])).toBe('done');
});
