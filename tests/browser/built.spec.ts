import { readFileSync } from 'node:fs';
import { test as plain, type Page } from '@playwright/test';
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

/** Waits until the service worker has stored the game. */
const kept = (page: Page) => page.evaluate(async () => { await navigator.serviceWorker.ready; });

test('the codes of the tests do nothing in the bundle, and it can hash what is typed', async ({ page }) => {
  await open(page);
  await page.click('#open-options');
  await page.fill('#code', 'test upgrades');
  await page.press('#code', 'Enter');
  await expect(page.locator('#code-status')).toHaveText('Error: code not exists.');
  await expect(page.locator('#cheat')).toBeHidden();
});

test('the game can be played offline once it has been opened', async ({ page, context }) => {
  await open(page);
  await kept(page);
  await context.setOffline(true);
  page.removeAllListeners('console'); // The counters of all players cannot be loaded, which is logged as an error.
  await page.goto('/?from=home');
  await loaded(page);
  expect(await page.evaluate(() => document.fonts.ready.then((all) => [...all].filter((f) => f.status === 'loaded').map((f) => f.family)))).toEqual(expect.arrayContaining(['Bangers', 'Rubik']));
  await page.click('#play-defense');
  await expect(page.locator('#wave')).toBeVisible();
  await drawn(page);
});

test('the service worker never shows an old version while online, and leaves other pages alone', async ({ page, context }) => {
  await open(page);
  await kept(page);
  const stored = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname)))).flat());
  expect(stored).toContain('/');
  expect(stored.filter((path) => path !== '/' && !path.startsWith('/assets/'))).toEqual([]);
  expect(stored.filter((path) => path.includes('stats'))).toEqual([]);
  // Requests of the worker only pass the routes of the context.
  await page.unrouteAll();
  await context.route((url) => url.pathname === '/', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Next version</title>' }));
  await page.goto('/');
  await expect(page).toHaveTitle('Next version');
  await context.unrouteAll();
  // A server in trouble is like none.
  await context.route((url) => url.pathname === '/', (route) => route.fulfill({ status: 503, body: 'down' }));
  page.removeAllListeners('console');
  await page.goto('/');
  await expect(page).toHaveTitle('Wafer Games');
  await page.goto('/stats.html');
  await expect(page).toHaveTitle('Wafer Games statistics');
});

test('the manifest is allowed by the policy, and its icons exist', async ({ page }) => {
  await open(page);
  const client = await page.context().newCDPSession(page);
  const { data, errors } = await client.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  const manifest = JSON.parse(data!) as { icons: { src: string; sizes: string }[] };
  const sizes = await page.evaluate((icons) => Promise.all(icons.map(async ({ src }) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return `${image.naturalWidth}x${image.naturalHeight}`;
  })), manifest.icons);
  expect(sizes).toEqual(manifest.icons.map((i) => i.sizes));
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
