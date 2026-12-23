import { expect, open, test } from './game';

test('Open TFS keeps the text when sending fails, then sends it, and Escape closes only the dialog', async ({ page }) => {
  // A failure with status 200, because the browser logs any other as an error on the page.
  let answer = 'not JSON', sent: Record<string, string> = {};
  await page.route('**/api/report', (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ body: answer });
  });
  await open(page);
  await page.click('#play-defense');
  await page.click('#pause');
  await page.click('#open-tfs');
  await page.fill('#tfs [name=title]', 'Wafer stuck');
  await page.fill('#tfs [name=description]', 'It hangs');
  await page.click('#tfs-send');
  await expect(page.locator('#tfs-status')).toContainText('could not be sent');
  await expect(page.locator('#tfs [name=description]')).toHaveValue('It hangs');

  answer = '{"number":7}';
  await page.click('#tfs-send');
  await expect(page.locator('#tfs-status')).toContainText('TFS #7');
  expect(sent).toMatchObject({ kind: 'bug', title: 'Wafer stuck', description: 'It hangs' });
  expect(sent.details).toContain('Zombie attack, wave 1');

  await page.keyboard.press('Escape');
  await expect(page.locator('#tfs')).toBeHidden();
  await expect(page.locator('#menu')).toBeVisible();
});
