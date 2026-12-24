import { readFileSync } from 'node:fs';
import { drawn, expect, open, test } from './game';

/** What Cloudflare Pages sends with every file; the server of the tests does not know this file. */
const HEADERS = Object.fromEntries([...readFileSync('public/_headers', 'utf8').matchAll(/^ +([\w-]+): (.+)$/gm)].map(([, name, value]) => [name.toLowerCase(), value]));

// The browser logs what the policy blocks as an error, which fails the test.
test.beforeEach(async ({ page }) => {
  expect(HEADERS['content-security-policy']).toContain("script-src 'self';");
  await page.route((url) => /^\/(stats\.html)?$/.test(url.pathname), async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), ...HEADERS } });
  });
});

test('the bundle that is deployed starts every mode', { tag: '@critical' }, async ({ page }) => {
  await open(page);
  await expect(page.locator('#build')).toHaveText(/^Build \d{8}\.\d{4} \([0-9a-f]+\)$/);
  expect(await page.evaluate(() => 'game' in window)).toBe(false); // No test hooks for players.
  expect(await page.evaluate(() => document.fonts.ready.then((all) => [...all].filter((f) => f.status === 'loaded').map((f) => f.family)))).toEqual(expect.arrayContaining(['Bangers', 'Rubik']));
  await page.click('#play-defense');
  await expect(page.locator('#wave')).toBeVisible();
  await drawn(page);
  await page.click('#pause');
  await page.click('#play-olympics');
  await expect(page.locator('#left')).toHaveText('8');
  await expect(page.locator('#left')).toBeVisible();
  await drawn(page);
  await page.click('#pause');
  await page.click('#play-practice');
  await expect(page.locator('#accuracy')).toBeVisible();
  await drawn(page);
});

test('the security headers allow the picture of a result, a report, a sync link and the statistics, and block foreign code', async ({ page }) => {
  await page.route('**/api/report', (route) => route.fulfill({ body: '{"number":7}' }));
  await open(page);
  await page.evaluate(async () => {
    const c = document.createElement('canvas');
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done));
    const picture = document.querySelector<HTMLImageElement>('#share-picture')!;
    picture.src = URL.createObjectURL(blob!);
    await picture.decode();
  });
  await page.click('#open-tfs');
  await page.fill('#tfs [name=title]', 'Wafer stuck');
  await page.click('#tfs-send');
  await expect(page.locator('#tfs-status')).toContainText('TFS #7');
  await page.click('#tfs-close');
  await page.route('**/api/save', (route) => route.fulfill({ body: '{"version":1}' }));
  await page.click('#open-options');
  await page.click('#sync-on');
  await expect(page.locator('#sync-status')).toHaveText('The link is ready.');

  await page.route('**/api/diagnostics?*', (route) => route.fulfill({ body: 'not JSON' }));
  await page.goto('/stats.html');
  await page.fill('#key', 'secret');
  await page.click('#login button');
  await expect(page.locator('#message')).toContainText('could not be loaded');

  // Last, and without the listener that fails the test, as these are logged as errors.
  page.removeAllListeners('console');
  expect(await page.evaluate(async () => {
    const s = document.createElement('script');
    s.textContent = 'window.foreign = true';
    document.body.append(s);
    const sent = await fetch('https://example.com/').then(() => 'sent', () => 'blocked');
    return [(window as any).foreign, sent];
  })).toEqual([undefined, 'blocked']);
});
