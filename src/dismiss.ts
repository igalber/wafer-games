/* Closing a toast or a tip with a tap or a swipe. Whatever begins on one never reaches the canvas, which has its own listeners. Imports nothing, as `fresh.ts` needs it first. */

/**
 * Lets the player close an element. `begun` is called as soon as the finger is lifted, `gone` after the animation.
 * Returns a function that puts it back in place and abandons a gesture or an animation under way.
 */
export function dismissible(e: HTMLElement, gone: () => void, begun?: () => void) {
  let press: { id: number; x: number; y: number } | null = null, leaving: Animation | null = null;
  const reset = () => {
    press = null;
    leaving?.cancel();
    leaving = null;
    e.style.translate = '';
  };
  const offset = (p: PointerEvent) => ({ dx: p.clientX - press!.x, dy: p.clientY - press!.y });
  e.addEventListener('pointerdown', (p) => {
    if (press || leaving) return; // A second tap on one that is leaving does nothing, here or in the game.
    press = { id: p.pointerId, x: p.clientX, y: p.clientY };
    e.setPointerCapture(p.pointerId);
  });
  e.addEventListener('pointermove', (p) => {
    if (press?.id !== p.pointerId) return;
    const { dx, dy } = offset(p);
    e.style.translate = `${dx}px ${dy}px`;
  });
  e.addEventListener('pointerup', (p) => {
    if (press?.id !== p.pointerId) return;
    const { dx, dy } = offset(p), far = Math.hypot(dx, dy), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    press = null;
    const from = `${dx}px ${dy}px`, on = 1 + 140 / far;
    // Thrown the way it was swiped, or popped like a bubble.
    leaving = e.animate(calm ? [{ opacity: 1 }, { opacity: 0 }]
      : far > 14 ? [{ translate: from, opacity: 1 }, { translate: `${dx * on}px ${dy * on}px`, rotate: `${dx < 0 ? -8 : 8}deg`, opacity: 0 }]
      : [{ scale: 1, opacity: 1 }, { scale: 1.08, opacity: 1, offset: 0.4 }, { scale: 0.6, opacity: 0 }], { duration: 180, easing: 'ease-out', fill: 'forwards' });
    leaving.onfinish = () => {
      gone();
      reset();
    };
    begun?.();
  });
  // Also after `pointercancel`; after `pointerup` there is nothing left to abandon.
  e.addEventListener('lostpointercapture', () => { if (press) reset(); });
  return reset;
}

/* ---------- Tips ---------- */

const hint = document.getElementById('hint')!;
/** The tips that have been closed, until there is another one. */
const closed = new Set<string>();
const restore = dismissible(hint, () => hint.classList.add('dismissed'), () => closed.add(hint.textContent!));

/**
 * Writes the hint, also if the player has closed it: then it is only not shown.
 * `label` is that of the wafer under the mouse. Showing it does not bring back the tip that was closed before.
 */
export function tell(text: string, label?: string) {
  if (hint.textContent === text) return;
  restore();
  hint.textContent = text;
  if (text && text !== label && !closed.has(text)) closed.clear();
  hint.classList.toggle('dismissed', closed.has(text));
}
