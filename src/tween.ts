type Tween = { t: number; dur: number; fn: (k: number) => void; ease: (k: number) => number; done: () => void };
const active = new Set<Tween>();

export const inOut = (k: number) => k * k * (3 - 2 * k);
export const easeIn = (k: number) => k * k;
/** Moves a toward b at the given rate, whatever the frame rate. */
export const damp = (a: number, b: number, rate: number, dt: number) => b + (a - b) * Math.exp(-rate * dt);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Runs fn with an eased 0..1 value; resolves when finished. */
export function tween(dur: number, fn: (k: number) => void, ease = inOut): Promise<void> {
  return new Promise((done) => active.add({ t: 0, dur, fn, ease, done }));
}
export const wait = (dur: number) => tween(dur, () => {});

/** Drops every running tween. Sequences awaiting one never resume, which is how a restart abandons them. */
export const cancelTweens = () => active.clear();

export function updateTweens(dt: number) {
  for (const tw of [...active]) {
    tw.t = Math.min(tw.t + dt, tw.dur);
    tw.fn(tw.ease(tw.t / tw.dur));
    if (tw.t >= tw.dur) {
      active.delete(tw);
      tw.done();
    }
  }
}
