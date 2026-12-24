/* The service worker: keeps a copy of the game for playing offline. `vite.config.ts` puts it at /sw.js in the build, with the two values below filled in.
   Online the page always comes from the server, so that nobody gets stuck on an old version; the copy is only for when that fails.
   A new worker waits until the old one's pages are closed, so the files of a game that is open are never taken away. Plain JavaScript, as it is not bundled. */

const FILES = /* files */ [];
const CACHE = 'wafer-games-' + /* version */ '';
/** Milliseconds to wait for the server on a bad connection before the copy is used. */
const PATIENCE = 5000;

/** The server answers an address it does not know with the page, so a missing script would come as HTML. */
const good = (path, answer) => answer.ok && (path === './') === (answer.headers.get('Content-Type') ?? '').includes('text/html');

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await Promise.all(FILES.map(async (path) => {
    const answer = await fetch(path, path === './' ? { cache: 'reload' } : {});
    if (!good(path, answer)) throw new Error(`not stored: ${path}`); // Then this worker is dropped, and the browser tries again later.
    await cache.put(path, answer);
  }));
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('wafer-games-') && name !== CACHE) await caches.delete(name);
})()));

const stored = async (what) => (await caches.open(CACHE)).match(what, { ignoreVary: true });

async function page(request) {
  const fresh = fetch(request);
  fresh.catch(() => {}); // It may fail after the copy has been used.
  const late = new Promise((_, fail) => setTimeout(fail, PATIENCE, new Error('late')));
  try {
    const answer = await Promise.race([fresh, late]);
    if (answer.status < 500) return answer;
  } catch { /* offline, or too slow */ }
  return (await stored('./')) ?? fresh;
}

self.addEventListener('fetch', (e) => {
  const { request } = e, url = new URL(request.url), home = new URL('./', self.location.href);
  if (request.method !== 'GET' || url.origin !== home.origin) return;
  // Everything else, such as the functions and the statistics page, goes to the server as if there were no worker.
  if (request.mode === 'navigate') {
    if (url.pathname === home.pathname) e.respondWith(page(request));
  } else if (url.pathname.startsWith(`${home.pathname}assets/`)) {
    // Their names change with their content, so a copy is never out of date.
    e.respondWith(stored(request).then((copy) => copy ?? fetch(request)));
  }
});
