import { readFileSync } from 'node:fs';
import { test as plain } from '@playwright/test';
import { drawn, expect, loaded, open, test } from './game';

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

test('the security headers allow the picture of a result, a report and the statistics, and block foreign code', async ({ page }) => {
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

// Without the watch for errors, as the browser logs the missing file.
plain('a page from before the last deployment reloads itself, once, and starts the game', async ({ page }) => {
  let visits = 0;
  // What such a page is left with: its own files from the cache, and the front page in place of those that are gone, as Cloudflare Pages answers.
  await page.route((url) => url.pathname === '/', async (route) => {
    const response = await route.fetch();
    const old = route.request().isNavigationRequest() && ++visits === 1;
    const body = await response.text();
    await route.fulfill({ response, body: old ? body.replace(/index-[\w-]+\.js/, 'index-old.js') : body });
  });
  await page.route('**/assets/index-old.js', async (route) => {
    const now = /assets\/index-[\w-]+\.js/.exec(await (await page.request.get('/')).text())![0];
    const response = await page.request.get('/' + now);
    await route.fulfill({ response, body: (await response.text()).replace(/main-[\w-]+\.js/g, 'main-old.js') });
  });
  let missing = 0;
  await page.route('**/assets/main-old.js', async (route) => {
    missing++;
    await route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
  });
  await page.goto('/');
  await loaded(page);
  expect([missing, visits]).toEqual([1, 2]);
});

plain('a build that cannot start does not reload itself', async ({ page }) => {
  let visits = 0;
  page.on('request', (r) => { if (r.isNavigationRequest()) visits++; });
  await page.route('**/assets/main-*.js', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#loading p')).toContainText('could not start');
  expect(visits).toBe(1);
});
