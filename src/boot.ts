/* Entry point: shows the loading screen, then loads the game behind it.
   Starting the game blocks the page, so the captions are CSS animations, which go on meanwhile. Keep this file free of heavy imports. */

import { track, trackError } from './diagnostics';
import { keepOffline } from './install';

const loading = document.getElementById('loading')!, hud = document.getElementById('hud')!;

// A load may be too short for more than one caption, so each visit starts at another one.
loading.style.setProperty('--from', String(Math.floor(Math.random() * loading.querySelectorAll('li').length)));

/** Whether the page was out of sight while it loaded. Browsers draw nothing then, so the game is only ready once the player looks at it, maybe hours later. */
let hidden = document.hidden;
document.addEventListener('visibilitychange', () => { hidden ||= document.hidden; });

/** Resolves once the loading screen has been drawn. A hidden tab draws nothing, hence the time limit. */
const drawn = new Promise<void>((done) => {
  requestAnimationFrame(() => requestAnimationFrame(() => done()));
  setTimeout(done, 250);
});

/**
 * Whether the site has another build than the one on this page. A deployment removes the files of the one before,
 * so an older page, such as a tab that the browser brought back, finds no game to load.
 */
async function outdated() {
  try {
    // Less than PATIENCE in worker.js: on a slower connection a reload would bring the stored copy, which may be this very page.
    const page = await fetch(location.href, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    return page.ok && !(await page.text()).includes(new URL(import.meta.url).pathname.split('/').pop()!);
  } catch {
    return false; // No connection: a reload would only replace the message with the browser's own.
  }
}

try {
  await drawn;
  await (await import('./main')).ready;
  hud.inert = false;
  track('visit', hidden ? {} : { load: Math.round(performance.now() / 100) / 10 });
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 500); // After the fade.
  keepOffline();
} catch (e) {
  if (await outdated()) location.reload();
  else {
    loading.classList.add('failed');
    loading.querySelector('p')!.textContent = 'The game could not start. Check the connection and reload the page.';
    trackError(e);
    throw e;
  }
}
