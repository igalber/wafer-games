import { onRequestGet, onRequestPost } from '../../functions/api/diagnostics';
import { SITE } from '../../functions/shared';
import { RELEASE } from '../../src/world';
import { database } from '../unit/d1';
import { expect, test } from './game';

/* The table of technology nodes on the statistics page, filled by the real function. */

test('the statistics show the nodes side by side once there is more than 28 nm', async ({ page }) => {
  const { sqlite, DB } = database();
  const send = async (node?: number) => onRequestPost({
    env: { DB }, request: new Request(`${SITE}/api/diagnostics`, { method: 'POST', headers: { Origin: SITE }, body: JSON.stringify({
      player: '00000000-0000-4000-8000-000000000001', name: 'run', mode: 'defense', data: { wave: 6, score: 1200, kills: 30, seconds: 90, upgrades: 3, node }, state: { release: RELEASE, badges: [], upgrades: [], score: 1200, metres: 0, streak: 0 },
    }) }),
  });
  await page.route('**/api/diagnostics?*', async (route) => {
    const answer = await onRequestGet({ env: { DB, STATS_KEY: 'secret' }, request: new Request(`${SITE}/api/diagnostics`, { headers: { Authorization: 'Bearer secret' } }) });
    await route.fulfill({ json: await answer.json() });
  });
  await page.route('**/api/moderate', (route) => route.fulfill({ json: { players: [] } }));
  await send();
  await page.goto('/stats.html');
  await page.fill('#key', 'secret');
  await page.click('#login button');
  await expect(page.locator('#stats')).toContainText('Where runs end');
  await expect(page.locator('.nodes')).toHaveCount(0);
  await send(1);
  await page.selectOption('#days', '0');
  await expect(page.locator('.nodes tr')).toHaveText(['NodePlayersRunsAverage waveBest waveMedian lengthBest score', '28 nm116.061.5 min1,200', '14 nm116.061.5 min1,200']);
  sqlite.close();
});
