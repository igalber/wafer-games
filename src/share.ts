import { drawCard, type Result } from './card';
import { $ } from './stage';

/* Share buttons for the menu, and the dialog that shares a result as a picture. */

/** The public address, also when the game is played from a dev server. Its page holds the link preview. */
const SITE_URL = document.querySelector<HTMLMetaElement>('meta[property="og:url"]')!.content;

/** Facebook and LinkedIn accept only the address and show the link preview. */
const SITES: [name: string, link: (text: string, url: string) => string][] = [
  ['WhatsApp', (text, url) => `https://wa.me/?text=${text}%20${url}`],
  ['X', (text, url) => `https://x.com/intent/tweet?text=${text}&url=${url}`],
  ['Facebook', (_, url) => `https://www.facebook.com/sharer/sharer.php?u=${url}`],
  ['LinkedIn', (_, url) => `https://www.linkedin.com/sharing/share-offsite/?url=${url}`],
];

/** Fills `row` with share buttons. `text` is asked for at each click, so it can hold the current score. `sheet` adds the system share sheet. */
export function shareButtons(row: HTMLElement, text: () => string, sheet = true) {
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
  if (sheet && 'share' in navigator) {
    add('More…', () => { navigator.share({ title: document.title, text: text(), url: SITE_URL }).catch(() => {}); }); // Rejects when dismissed.
  }
}

/* ---------- Sharing a result ---------- */
const dialog = $('share') as HTMLDialogElement;
const picture = $('share-picture') as HTMLImageElement;
const send = $('share-send'), save = $('share-save') as HTMLAnchorElement, copy = $('share-copy');
let message = '';
let file: File | null = null;

/** Shows the picture of a result with the ways to share it. The picture is ready before a share button is pressed, because browsers only allow sharing right after a press. */
export async function shareResult(result: Result, text: string) {
  const blob = await drawCard(result, SITE_URL.replace(/^https?:\/\/|\/$/g, ''));
  if (!blob || dialog.open) return;
  message = text;
  file = new File([blob], 'wafer-games.png', { type: blob.type });
  URL.revokeObjectURL(picture.src);
  picture.src = save.href = URL.createObjectURL(blob);
  picture.alt = `${result.mode}. ${result.label}: ${result.value}`;
  send.hidden = !navigator.canShare?.({ files: [file] });
  copy.hidden = !('ClipboardItem' in window && navigator.clipboard);
  copy.textContent = 'Copy image';
  dialog.showModal();
}
send.addEventListener('click', () => {
  // The address goes in the text, because many apps drop a separate one when there is a file.
  navigator.share({ files: [file!], text: `${message} ${SITE_URL}` }).catch(() => {}); // Rejects when dismissed.
});
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.write([new ClipboardItem({ [file!.type]: file! })]);
    copy.textContent = 'Copied';
  } catch {
    copy.textContent = 'Could not copy';
  }
  setTimeout(() => { copy.textContent = 'Copy image'; }, 2000);
});
shareButtons($('share-link'), () => message, false);
$('share-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // The backdrop.
dialog.addEventListener('keydown', (e) => e.stopPropagation()); // Escape closes the dialog, and must not open the menu too.
