/* Installing the game as an app: the button on the menu, and the service worker (worker.js) that keeps the game for playing offline.
   Imported by boot.ts, as the browser may offer the installation before the game has loaded, so keep it free of imports. */

/** What Chromium browsers fire once the page can be installed. TypeScript does not know it. */
interface InstallEvent extends Event { prompt(): Promise<unknown> }

/** Whether the game runs as an installed app. Safari on iPhones has its own way to tell. */
export const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** iPhones and iPads: only the player can install there, through the share menu. */
const apple = 'standalone' in navigator && navigator.maxTouchPoints > 1;

const button = document.getElementById('install')!, dialog = document.getElementById('install-how') as HTMLDialogElement;
let offer: InstallEvent | null = null;
const show = () => { button.hidden = installed || !(offer || apple); };

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // No banner by the browser; the button is enough.
  offer = e as InstallEvent;
  show();
});
addEventListener('appinstalled', () => {
  offer = null;
  show();
});
button.addEventListener('click', () => {
  if (!offer) return dialog.showModal();
  void offer.prompt().catch(() => {});
  offer = null; // It works only once. The browser fires another one if the player may be asked again.
  show();
});
document.getElementById('install-close')!.addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // The backdrop.
dialog.addEventListener('keydown', (e) => e.stopPropagation()); // Escape closes the dialog, and must not open the menu too.
show();

/** Stores the game for playing offline. To be called when it has loaded, so as not to slow that down. The dev server has no worker. */
export function keepOffline() {
  // It may be refused, as in private windows; the game then works as before, online only.
  if (import.meta.env.PROD) navigator.serviceWorker?.register('sw.js').catch(() => {});
}
