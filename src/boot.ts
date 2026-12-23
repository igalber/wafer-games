/* Entry point: shows the loading screen, then loads the game behind it.
   Starting the game blocks the page, so the captions are CSS animations, which go on meanwhile. Keep this file free of heavy imports. */

const loading = document.getElementById('loading')!, hud = document.getElementById('hud')!;

// A load may be too short for more than one caption, so each visit starts at another one.
loading.style.setProperty('--from', String(Math.floor(Math.random() * loading.querySelectorAll('li').length)));

/** Resolves once the loading screen has been drawn. A hidden tab draws nothing, hence the time limit. */
const drawn = new Promise<void>((done) => {
  requestAnimationFrame(() => requestAnimationFrame(() => done()));
  setTimeout(done, 250);
});

try {
  performance.mark('boot'); await drawn; performance.mark('drawn');
  await (await import('./main')).ready;
  performance.mark('ready'); hud.inert = false;
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 500); // After the fade.
} catch (e) {
  loading.classList.add('failed');
  loading.querySelector('p')!.textContent = 'The game could not start. Check the connection and reload the page.';
  throw e;
}

export {}; // Makes this a module, which may await.
