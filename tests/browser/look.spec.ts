import { atSite, expect, loaded, open, test } from './game';

for (const [width, height] of [[390, 844], [360, 640]]) test(`the numbers stay clear of the menu button at ${width} pixels`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await open(page);
  // The longest numbers to be expected.
  const longest = { defense: { wave: '23', score: '14820', ram: '640 GB' }, olympics: { 'far-best': '161.4 m', left: '8', total: '969.6 m', injured: '2' }, practice: { closed: '248', accuracy: '100%', streak: '148' } };
  for (const [mode, numbers] of Object.entries(longest)) {
    await page.click(`#play-${mode}`);
    const gap = await page.evaluate((numbers) => {
      for (const [id, text] of Object.entries(numbers)) document.getElementById(id)!.textContent = text;
      if ('injured' in numbers) document.getElementById('injured-stat')!.hidden = false;
      const ends = [...document.querySelectorAll('.stats div')].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().right);
      return document.getElementById('pause')!.getBoundingClientRect().left - Math.max(...ends);
    }, numbers);
    expect(gap, mode).toBeGreaterThan(0);
    await page.click('#pause');
  }
});

for (const [width, height] of [[1280, 720], [390, 844], [360, 640]]) test(`the counters on the menu hold large numbers at ${width} pixels`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await atSite(page, { shattered: 888_888, bonked: 888_888 });
  await open(page);
  await expect(page.locator('#menu-shattered')).toHaveText('888,888');
  const room = await page.evaluate(() => [...document.querySelectorAll('#tally div')].map((div) => {
    const range = document.createRange();
    return div.getBoundingClientRect().right - Math.max(...[...div.querySelectorAll('b, span')].map((e) => { range.selectNodeContents(e); return range.getBoundingClientRect().right; }));
  }));
  for (const r of room) expect(r).toBeGreaterThan(0);
  // The whole menu shows without scrolling, except on the smallest phone.
  if (width > 360) expect(await page.evaluate(() => { const m = document.getElementById('menu')!; return m.scrollHeight - m.clientHeight; })).toBe(0);
});

test('nothing in the menu and the dialogs is wider than a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.addInitScript(() => localStorage.setItem('wafer-games.scores-2', JSON.stringify({ runs: [{ at: Date.UTC(2026, 11, 28, 12), score: 148200, wave: 30, kills: 1234, ram: 9999, upgrades: 40 }] })));
  await open(page);
  const sideways = (id: string) => page.evaluate((id) => { const e = document.getElementById(id)!; return e.scrollWidth - e.clientWidth; }, id);
  expect(await sideways('menu')).toBe(0);
  for (const id of ['badges', 'scores', 'options', 'tfs']) {
    await page.click(`#open-${id}`);
    expect(await sideways(id), id).toBe(0);
    if (id === 'scores') {
      await page.click('#tab-runs');
      expect(await sideways(id), 'zombie runs').toBe(0);
      const long = { name: 'WWWWWWWWWWWWWWWW', country: 'IL', wave: 30 };
      await page.route('**/api/board?*', (route) => route.fulfill({ json: { defense: [{ ...long, value: 148200 }], night: [{ ...long, value: 3599, wave: 9999 }], olympics: [{ ...long, value: 89.3 }] } }));
      await page.click('#tab-world');
      await expect(page.locator('#world-lists table')).toHaveCount(3);
      expect(await sideways(id), 'world').toBe(0);
    }
    await page.click(`#${id}-close`);
  }
});

test('with everything unlocked, the start button keeps its size on a phone on its side', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await open(page);
  await page.evaluate(() => { localStorage['wafer-games.cheat'] = 'upgrades'; });
  await page.reload();
  await loaded(page);
  await page.click('#play-defense');
  await expect(page.locator('#offer')).toBeHidden();
  expect((await page.locator('#run').boundingBox())!.height).toBeLessThan(80);
});

test('an aimed weapon can be told from the others', async ({ page }) => {
  await open(page, { ram: 0, owned: ['servo1', 'port1', 'toss1', 'laser1', 'xray1'] });
  const ring = (id: string) => page.locator(id).evaluate((e) => getComputedStyle(e).boxShadow);
  await page.click('#play-defense');
  await page.click('#run');
  await page.evaluate(async () => {
    const g = (window as any).game;
    g.startWave();
    for (let i = 0; i < 90; i++) { g.update(1 / 30); for (let k = 0; k < 8; k++) await null; }
    g.fire('laser');
  });
  await expect(page.locator('#laser')).toHaveAttribute('aria-pressed', 'true');
  expect(await ring('#laser')).not.toBe(await ring('#xray'));
});
