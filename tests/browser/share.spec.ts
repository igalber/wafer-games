import type { Page } from '@playwright/test';
import { expect, open, play, test } from './game';

/* The system share sheet, the clipboard and the WhatsApp tab are replaced by recorders. */

type Sent = { shared: { name: string; type: string; size: number; text: string }[]; copied: string[]; opened: string[] };
const sent = (page: Page) => page.evaluate(() => (window as any).sent as Sent);

/** `sheet` is a phone with a share sheet, which ends with the given error, if any. */
async function finishLot(page: Page, { sheet = false, error = '', clipboard = true }) {
  await page.addInitScript(({ sheet, error, clipboard }) => {
    const sent: Sent = (window as any).sent = { shared: [], copied: [], opened: [] };
    window.open = (url) => { sent.opened.push(String(url)); return null; };
    const media = window.matchMedia.bind(window);
    window.matchMedia = (q) => (q === '(pointer: coarse)' ? { matches: sheet } as MediaQueryList : media(q));
    Object.defineProperty(navigator, 'canShare', { value: () => true }); // Computers have a sheet too, which is not to be used.
    Object.defineProperty(navigator, 'share', { value: async ({ files, text }: { files: File[]; text: string }) => {
      sent.shared.push({ name: files[0].name, type: files[0].type, size: files[0].size, text });
      if (error) throw new DOMException('', error);
    } });
    Object.defineProperty(navigator, 'clipboard', { value: { write: async (items: ClipboardItem[]) => {
      if (!clipboard) throw new DOMException('', 'NotAllowedError');
      sent.copied.push(...items[0].types);
    } } });
  }, { sheet, error, clipboard });
  await open(page);
  await page.click('#play-olympics');
  await play(page, 'olympics', '#lot', 300);
  await page.click('#lot-share');
  await expect(page.locator('#share')).toBeVisible();
}
const whatsApp = (page: Page) => page.locator('#share-link').getByRole('button', { name: 'WhatsApp' }).click();

test('on a phone, WhatsApp gets the picture of the result with the text', async ({ page }) => {
  await finishLot(page, { sheet: true });
  await expect(page.locator('#share-hint')).toContainText('share menu');
  await whatsApp(page);
  await expect.poll(async () => (await sent(page)).shared.length).toBe(1);
  const { shared: [picture], opened } = await sent(page);
  expect(picture).toMatchObject({ name: 'wafer-games.png', type: 'image/png' });
  expect(picture.size).toBeGreaterThan(1000);
  expect(picture.text).toMatch(/I tossed a wafer .* https:\/\/wafer-games\.pages\.dev\/$/);
  expect(opened).toEqual([]);
});

test('closing the share sheet changes nothing', async ({ page }) => {
  await finishLot(page, { sheet: true, error: 'AbortError' });
  await whatsApp(page);
  await expect.poll(async () => (await sent(page)).shared.length).toBe(1);
  await expect(page.locator('#share-hint')).toContainText('share menu');
  expect((await sent(page)).opened).toEqual([]);
});

test('a share sheet that is refused asks the player to attach the picture, and the next press opens WhatsApp', async ({ page }) => {
  await finishLot(page, { sheet: true, error: 'NotAllowedError' });
  await whatsApp(page);
  await expect(page.locator('#share-hint')).toContainText('attach');
  await whatsApp(page);
  await expect.poll(async () => (await sent(page)).opened.length).toBe(1);
});

test('on a computer, WhatsApp opens with the text and the picture is copied', async ({ page }) => {
  await finishLot(page, {});
  await expect(page.locator('#share-hint')).toContainText('Paste');
  await whatsApp(page);
  await expect.poll(async () => (await sent(page)).opened.length).toBe(1);
  const { shared, copied, opened } = await sent(page);
  expect(shared).toEqual([]);
  expect(copied).toEqual(['image/png']);
  expect(opened[0]).toMatch(/^https:\/\/wa\.me\/\?text=I%20tossed/);
});

test('when the picture cannot be copied, WhatsApp still opens and the player is told to attach it', async ({ page }) => {
  await finishLot(page, { clipboard: false });
  await whatsApp(page);
  await expect.poll(async () => (await sent(page)).opened.length).toBe(1);
  await expect(page.locator('#share-hint')).toContainText('attach');
});
