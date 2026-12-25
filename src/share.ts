import { drawCard, type Result } from './card';
import { track } from './diagnostics';
import { $ } from './stage';

/* Share buttons for the menu, and the dialog that shows a result as a picture. */

/** The public address, also when the game is played from a dev server. Its page holds the link preview. */
export const SITE_URL = document.querySelector<HTMLMetaElement>('meta[property="og:url"]')!.content;

const icon = (paths: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const line = (d: string) => icon(`<path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`);
const WHATSAPP = icon('<path fill="#25d366" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/>');
const LINK = line('M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L12 5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19');
const CHECK = line('M4 12.5l5.5 5.5L20 6.5');

/** Opens WhatsApp with a text and the address of the game, never another one: all of it goes to the server of WhatsApp. A link like this cannot carry a picture. */
const openWhatsApp = (text: string) => window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${SITE_URL}`)}`, '_blank', 'noopener');

/** Fills `row` with share buttons. `text` is asked for at each click, so it can hold the current score. `whatsApp` is what that button does with it; null leaves it out.
    `secret` is a link to give instead of the game's address; handing on one's own save is not counted as sharing. */
export function shareButtons(row: HTMLElement, text: () => string, whatsApp: ((text: string) => void) | null = openWhatsApp, secret?: () => string) {
  const add = (way: string, click: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.addEventListener('click', () => {
      if (!secret) track('share', { way });
      click();
    });
    row.append(b);
    // Small screens show only the icon; the name stays there for screen readers.
    return (picture: string, name: string) => { b.innerHTML = `${picture}<b>${name}</b>`; };
  };
  if (whatsApp) add('whatsapp', () => whatsApp(text()))(WHATSAPP, 'WhatsApp');
  const show = add('link', async () => {
    const address = secret?.() ?? SITE_URL;
    try {
      await navigator.clipboard.writeText(address);
      show(CHECK, 'Copied');
      setTimeout(() => show(LINK, 'Copy link'), 2000);
    } catch {
      prompt('Copy this link', address); // No clipboard access, as in some in-app browsers.
    }
  });
  show(LINK, 'Copy link');
}

/* ---------- Sharing a result ---------- */
const dialog = $('share') as HTMLDialogElement;
const picture = $('share-picture') as HTMLImageElement;
const save = $('share-save') as HTMLAnchorElement;
const hint = $('share-hint');
let message = '';
let file: File;

/**
 * How the picture gets into WhatsApp. Only the system share sheet can hand over a file, and on phones WhatsApp is in it.
 * Computers often have no WhatsApp there, so the picture is copied, to be pasted into the chat.
 */
type Way = 'sheet' | 'paste' | 'attach';
const HINTS: Record<Way, string> = {
  sheet: 'To send the picture, tap the WhatsApp button, then choose WhatsApp in the share menu.',
  paste: 'The WhatsApp button also copies the picture. Paste it into the chat.',
  attach: 'To send the picture on WhatsApp, save it and attach it to the chat.',
};
let way: Way = 'attach';
function setWay(w: Way) {
  way = w;
  hint.textContent = HINTS[w];
}
function bestWay(): Way {
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) return 'sheet';
  return 'ClipboardItem' in window && navigator.clipboard ? 'paste' : 'attach';
}

async function sendPicture(text: string) {
  if (way === 'sheet') {
    try {
      // The address goes in the text, because many apps drop a separate one when there is a file.
      await navigator.share({ files: [file], text: `${text} ${SITE_URL}` });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setWay('attach'); // An AbortError is the player closing the sheet.
    }
    return;
  }
  if (way === 'paste') {
    try {
      await navigator.clipboard.write([new ClipboardItem({ [file.type]: file })]); // Before the new tab takes the focus, which copying needs.
    } catch {
      setWay('attach');
    }
  }
  openWhatsApp(text);
}

/** Shows the picture of a result with the share buttons and a link that saves it. The picture is ready before a button is pressed, because browsers only allow sharing right after a press. */
export async function shareResult(result: Result, text: string) {
  const blob = await drawCard(result, SITE_URL.replace(/^https?:\/\/|\/$/g, ''));
  if (!blob || dialog.open) return;
  message = text;
  file = new File([blob], 'wafer-games.png', { type: blob.type });
  setWay(bestWay());
  URL.revokeObjectURL(picture.src);
  picture.src = save.href = URL.createObjectURL(blob);
  picture.alt = `${result.mode}. ${result.label}: ${result.value}`;
  dialog.showModal();
}
save.addEventListener('click', () => track('share', { way: 'picture' }));
shareButtons($('share-link'), () => message, (text) => void sendPicture(text));
$('share-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // The backdrop.
dialog.addEventListener('keydown', (e) => e.stopPropagation()); // Escape closes the dialog, and must not open the menu too.
