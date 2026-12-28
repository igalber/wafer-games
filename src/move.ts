import { NODES } from './balance';
import { moved } from './achievements';
import { $ } from './dom';
import { write } from './formula';
import { progress } from './progress';
import { playShrink } from './shrink';
import { sync } from './sync';

/* The move to the next technology node: its buttons, on the upgrade screen and once in the result of a run, the question before it, and the move itself. */

const dialog = $('move') as HTMLDialogElement, buttons = [$('shrink-open'), $('over-shrink')];
/** Milliseconds after which the animation covers the screen, so that the next node can be put under it. */
const COVERED = 400;

/** Shows one of the buttons, or hides it while there is nowhere to move to. */
export function drawMove(button: HTMLElement, shown = progress.shrinkable) {
  button.hidden = !shown;
  button.classList.toggle('shrink-ready', shown);
  write(button, shown ? `Move to ${NODES[progress.node + 1].name}` : '');
}
/** `open` shows the upgrades anew, those of the next node. */
export function offerMove(open: () => void) {
  for (const button of buttons) button.addEventListener('click', () => {
    if (!progress.shrinkable) return open(); // Moved in another tab, or on another device.
    const here = NODES[progress.node], next = NODES[progress.node + 1];
    write($('move-title'), `Move to ${next.name}?`);
    $('move-score').textContent = `${next.score / here.score}`;
    write($('move-no'), `Stay on ${here.name}`);
    write($('move-yes'), `Move to ${next.name}`);
    dialog.showModal();
    dialog.scrollTop = 0;
    $('move-no').focus({ preventScroll: true });
  });
  $('move-no').addEventListener('click', () => dialog.close());
  $('move-yes').addEventListener('click', async () => {
    if (!dialog.open) return; // A double click.
    dialog.close();
    const from = progress.node;
    // Saved before anything is shown, so it is done, and only once, whatever happens to the page.
    if (progress.shrink()) {
      void sync();
      const move = playShrink(from, progress.node);
      moved(progress.node); // Its toast waits for the animation.
      await Promise.race([move, new Promise((done) => setTimeout(done, COVERED))]);
    }
    open();
  });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // The backdrop.
  dialog.addEventListener('keydown', (e) => e.stopPropagation()); // Escape closes it, and must not open the menu too.
}
