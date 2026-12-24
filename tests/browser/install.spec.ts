import type { Page } from '@playwright/test';
import { atSite, expect, open, test } from './game';

/* The dev server has no service worker; playing offline is tested with the bundle, in built.spec.ts. */

/** As Chromium does when the page can be installed. The headless one never does. */
const offer = (page: Page) => page.evaluate(() => {
  dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => { (window as any).asked = ((window as any).asked ?? 0) + 1; } }));
});
const iPhone = (page: Page, standalone: boolean) => page.addInitScript((standalone) => {
  Object.defineProperty(navigator, 'standalone', { value: standalone });
  Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
}, standalone);

test('the install button shows only while the browser offers it, and asks once', async ({ page }) => {
  await open(page);
  const button = page.locator('#install');
  await expect(button).toBeHidden();
  await offer(page);
  await button.click();
  expect(await page.evaluate(() => (window as any).asked)).toBe(1);
  await expect(button).toBeHidden();
  await offer(page); // The player said no, and may be asked again.
  await expect(button).toBeVisible();
  await page.evaluate(() => dispatchEvent(new Event('appinstalled')));
  await expect(button).toBeHidden();
});

test('on an iPhone the button tells how to install', async ({ page }) => {
  await iPhone(page, false);
  await open(page);
  await page.click('#install');
  await expect(page.locator('#install-how')).toContainText('Add to Home Screen');
  await page.keyboard.press('Escape');
  await expect(page.locator('#install-how')).toBeHidden();
  await expect(page.locator('#menu')).toBeVisible();
  await page.click('#open-options');
  await expect(page.locator('#sync-paste')).toBeHidden(); // Only the app needs it.
});

test('the installed app has no install button, and takes a sync link that is pasted', async ({ page }) => {
  await iPhone(page, true);
  await atSite(page);
  await open(page);
  await expect(page.locator('#install')).toBeHidden();
  await page.click('#open-options');
  await page.fill('#sync-link', 'https://wafer-games.pages.dev/');
  await page.press('#sync-link', 'Enter');
  await expect(page.locator('#sync-status')).toHaveText('This is not a sync link.');
  // The key opens the same dialog as a link does; what follows is tested in sync.spec.ts.
  let asked = '';
  await page.route('**/api/save', (route) => {
    asked = route.request().postData()!;
    return route.fulfill({ body: 'not a save' });
  });
  const key = 'abcdefghijklmnopqrstuv';
  await page.fill('#sync-link', ` https://wafer-games.pages.dev/#sync=${key} `);
  await page.press('#sync-link', 'Enter');
  await expect(page.locator('#join-title')).toHaveText('Not loaded');
  expect(asked).toContain('"id"');
  expect(asked).not.toContain(key);
});
