/* Share buttons, for the menu and the game-over panel. */

/** The public address, also when the game is played from a dev server. Its page holds the link preview. */
const SITE_URL = document.querySelector<HTMLMetaElement>('meta[property="og:url"]')!.content;

/** Facebook and LinkedIn accept only the address and show the link preview. */
const SITES: [name: string, link: (text: string, url: string) => string][] = [
  ['WhatsApp', (text, url) => `https://wa.me/?text=${text}%20${url}`],
  ['X', (text, url) => `https://x.com/intent/tweet?text=${text}&url=${url}`],
  ['Facebook', (_, url) => `https://www.facebook.com/sharer/sharer.php?u=${url}`],
  ['LinkedIn', (_, url) => `https://www.linkedin.com/sharing/share-offsite/?url=${url}`],
];

/** Fills `row` with share buttons. `text` is asked for at each click, so it can hold the current score. */
export function shareButtons(row: HTMLElement, text: () => string) {
  const add = (name: string, click: (b: HTMLButtonElement) => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.addEventListener('click', () => click(b));
    row.append(b);
  };
  for (const [name, link] of SITES) {
    add(name, () => window.open(link(encodeURIComponent(text()), encodeURIComponent(SITE_URL)), '_blank', 'noopener'));
  }
  add('Copy link', async (b) => {
    try {
      await navigator.clipboard.writeText(SITE_URL);
      b.textContent = 'Copied';
      setTimeout(() => { b.textContent = 'Copy link'; }, 2000);
    } catch {
      prompt('Copy this link', SITE_URL); // No clipboard access, as in some in-app browsers.
    }
  });
  // The system share sheet, which mostly phones have.
  if ('share' in navigator) {
    add('More…', () => { navigator.share({ title: document.title, text: text(), url: SITE_URL }).catch(() => {}); }); // Rejects when dismissed.
  }
}
