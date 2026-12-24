/* Entry point: shows the loading screen, then loads the game behind it.
   Starting the game blocks the page, so the captions are CSS animations, which go on meanwhile. Keep this file free of heavy imports. */

import { track, trackError } from './diagnostics';
import { keepOffline } from './install';

const loading = document.getElementById('loading')!, hud = document.getElementById('hud')!;

// A load may be too short for more than one caption, so each visit starts at another one.
loading.style.setProperty('--from', String(Math.floor(Math.random() * loading.querySelectorAll('li').length)));

/** Resolves once the loading screen has been drawn. A hidden tab draws nothing, hence the time limit. */
const drawn = new Promise<void>((done) => {
  requestAnimationFrame(() => requestAnimationFrame(() => done()));
  setTimeout(done, 250);
});

try {
  await drawn;
  await (await import('./main')).ready;
  hud.inert = false;
  track('visit', { load: Math.round(performance.now() / 100) / 10 });
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 500); // After the fade.
  keepOffline();
} catch (e) {
  loading.classList.add('failed');
  loading.querySelector('p')!.textContent = 'The game could not start. Check the connection and reload the page.';
  trackError(e);
  throw e;
}
