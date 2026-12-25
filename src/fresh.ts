import { award } from './achievements';
import { renewBoard } from './board';
import { nodes, progress, wipe } from './progress';
import { change, settings } from './settings';
import { $ } from './stage';
import { startOver, synced } from './sync';

/* The offer to those who had half of the upgrades or more when the storeroom came: to start afresh, for an achievement and a badge on the World board.
   It is only an offer. Once it has been answered it never comes back, on no device. */

const dialog = $('fresh') as HTMLDialogElement;

/** To be called when the upgrades are shown. */
export function offerFresh() {
  if (!progress.veteran || settings.offered || dialog.open) return;
  $('fresh-text').textContent = `You own ${progress.count} upgrades. There are ${nodes.length} now, and a storeroom to fill. Start over to play it from the beginning, or carry on as you are.`;
  $('fresh-synced').hidden = !synced();
  dialog.showModal();
}
$('fresh-no').addEventListener('click', () => {
  change('offered', true);
  dialog.close();
});
$('fresh-yes').addEventListener('click', () => {
  change('offered', true);
  award('early', true);
  wipe(true);
  renewBoard();
  startOver(true);
  location.reload(); // Everything reads its part again, as for a new player.
});
dialog.addEventListener('keydown', (e) => e.stopPropagation()); // Escape puts it off until the upgrades are opened again.
