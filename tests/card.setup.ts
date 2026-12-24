import { test } from '@playwright/test';
import { cardIn } from './proof';

// Runs before the browser tests of the full suite, which do not start when it fails. `summary.ts` puts the card into the result.
test('the 3D is drawn on a graphics card', async ({ page }, info) => {
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    return gl ? String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)) : 'nothing: no WebGL';
  });
  const card = cardIn(renderer);
  if (!card) throw new Error(`The full suite needs a graphics card, but the browser draws with ${renderer}. Run it on a computer with a card; "npm run test:fast" works without one.`);
  info.annotations.push({ type: 'card', description: card });
});
