import { $ } from './stage';

/* "Open TFS": the dialog in which a player reports a bug or an idea. functions/api/report.ts makes a GitHub issue of it. */

const dialog = $('tfs') as HTMLDialogElement;
const form = $('tfs-form') as HTMLFormElement;
const send = $('tfs-send') as HTMLButtonElement;
const status = $('tfs-status');

/** `details` describes the state of the game; it is asked for when a report is sent. */
export function reportButton(button: HTMLElement, details: () => string) {
  button.addEventListener('click', () => {
    status.textContent = '';
    dialog.showModal();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (send.disabled) return;
    const fields = new FormData(form);
    send.disabled = true;
    status.textContent = 'Sending…';
    try {
      const answer = await fetch('api/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...Object.fromEntries(fields), details: details() }),
        signal: AbortSignal.timeout(20_000),
      });
      if (answer.status === 429) {
        status.textContent = 'Too many reports today. Please try again tomorrow.';
        return;
      }
      if (!answer.ok) throw new Error(String(answer.status));
      const { number } = await answer.json() as { number: number };
      form.reset();
      status.textContent = `TFS #${number} is open. Thank you!`;
    } catch {
      status.textContent = 'The report could not be sent. Your text is still here, so you can try again.';
    } finally {
      send.disabled = false;
    }
  });
}
$('tfs-close').addEventListener('click', () => dialog.close());
