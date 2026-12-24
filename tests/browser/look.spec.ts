import { expect, loaded, open, test } from './game';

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

test('nothing in the menu and the dialogs is wider than a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page);
  const sideways = (id: string) => page.evaluate((id) => { const e = document.getElementById(id)!; return e.scrollWidth - e.clientWidth; }, id);
  expect(await sideways('menu')).toBe(0);
  for (const id of ['badges', 'options', 'tfs']) {
    await page.click(`#open-${id}`);
    expect(await sideways(id), id).toBe(0);
    await page.click(`#${id}-close`);
  }
});

test('with everything unlocked, the start button keeps its size on a phone on its side', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await open(page);
  await page.evaluate(() => { localStorage['wafer-games.cheat'] = '1'; });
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
