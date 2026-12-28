let ctx: AudioContext | null = null;
let master: GainNode;
let muted = false, volume = 1;
/** Loudness is heard in steps of ratio, so the lower half of the slider gets more room. */
const gain = () => (muted ? 0 : 0.5 * volume ** 2);

/** Must first be called from a user gesture. */
export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = gain();
    master.connect(ctx.destination);
  }
  void ctx.resume();
}
export function setMuted(m: boolean) {
  muted = m;
  if (ctx) master.gain.value = gain();
}
/** From 0 to 1. */
export function setVolume(v: number) {
  volume = v;
  if (ctx) master.gain.value = gain();
}

function tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0, out: AudioNode = master) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur);
}
function noise(freq: number, dur: number, vol: number) {
  if (!ctx) return;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const s = ctx.createBufferSource();
  s.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 0.7;
  const g = ctx.createGain();
  g.gain.value = vol;
  s.connect(f).connect(g).connect(master);
  s.start();
}

export const sfx = {
  servo: (dur: number) => tone('triangle', 180, 320, dur, 0.09),
  clunk: () => { tone('sine', 130, 55, 0.18, 0.6); noise(900, 0.08, 0.4); },
  chime: () => { tone('sine', 880, 880, 0.25, 0.14); tone('sine', 1318, 1318, 0.4, 0.14, 0.11); },
  whoosh: () => noise(700, 0.7, 0.9),
  /** A body hitting the floor, then a slow falling minor phrase. */
  injury: () => {
    tone('sine', 95, 38, 0.35, 0.9, 0.1);
    tone('sine', 70, 32, 0.4, 0.8, 0.6);
    [440, 415, 349, 330, 220].forEach((f, i) => {
      tone('triangle', f, f * 0.985, 1.5, 0.16, 1 + i * 0.65);
      tone('sine', f / 2, f / 2, 1.7, 0.14, 1 + i * 0.65);
    });
  },
  /** A zombie hitting the floor, with a groan. */
  down: () => {
    tone('sine', 110, 40, 0.3, 0.8);
    tone('sawtooth', 150 + Math.random() * 50, 60, 0.6, 0.12);
  },
  /** A wafer to the head: a hollow knock, then a quick rising fanfare. */
  headshot: () => {
    tone('sine', 340, 90, 0.16, 0.9);
    [784, 1175, 1568].forEach((f, i) => tone('square', f, f, i === 2 ? 0.4 : 0.1, 0.11, 0.1 + i * 0.08));
  },
  /** Wave progress, from 0 to 1: climbs an octave. */
  bonk: (k: number) => { const f = 520 * 2 ** k; tone('triangle', f, f, 0.16, 0.2); tone('sine', f * 1.5, f * 1.5, 0.22, 0.12, 0.06); },
  groan: () => {
    const f = 75 + Math.random() * 45;
    tone('sawtooth', f, f * 1.35, 0.5, 0.05);
    tone('sawtooth', f * 1.35, f * 0.8, 0.9, 0.05, 0.45);
  },
  /** The boss arrives, or gets angry. */
  roar: () => {
    tone('sawtooth', 95, 42, 1.5, 0.3);
    tone('square', 63, 31, 1.7, 0.16, 0.05);
    noise(320, 1.3, 1);
  },
  boom: () => { tone('sine', 120, 26, 0.9, 1.1); noise(240, 1, 2.2); noise(1500, 0.35, 0.8); },
  /** An overhead carrier is knocked off its rail: a clang, and a whistle on the way down. */
  unhook: () => { noise(2300, 0.12, 1); tone('square', 420, 180, 0.12, 0.2); tone('sine', 1500, 420, 0.55, 0.14, 0.06); },
  /** It lands: a slam, crumpling metal, and one wheel that rolls away. */
  crash: () => {
    tone('sine', 105, 30, 0.5, 1.1);
    noise(420, 0.5, 1.8);
    // Wafers ringing as they spill.
    [0.08, 0.14, 0.23, 0.3, 0.41, 0.47, 0.6].forEach((t, i) => tone('sine', 3100 + (i % 3) * 650, 2600, 0.07, 0.08, t));
    [0.04, 0.12, 0.19, 0.31].forEach((t, i) => tone('square', 900 - i * 130, 260, 0.09, 0.1, t));
    [0.5, 0.64, 0.76, 0.86, 0.94, 1].forEach((t, i) => tone('triangle', 1250, 1100, 0.05, 0.16 - i * 0.02, t));
  },
  laser: (dur: number) => { tone('sawtooth', 920, 640, dur, 0.09); tone('square', 1840, 1300, dur, 0.04); noise(3000, dur, 0.3); },
  xray: () => { tone('sine', 60, 2400, 0.3, 0.25); tone('square', 2400, 90, 0.6, 0.1, 0.25); noise(6000, 0.5, 0.5); },
  litho: (dur: number) => { tone('square', 70, 70, dur, 0.06); tone('sine', 2100, 2600, dur, 0.05); },
  expose: () => { tone('square', 1500, 500, 0.09, 0.09); noise(4200, 0.08, 0.4); },
  freeze: () => { noise(3800, 0.9, 1); tone('sine', 1800, 300, 0.8, 0.12); },
  /** A message box pops up. */
  error: () => { tone('triangle', 523, 523, 0.3, 0.07); tone('triangle', 392, 392, 0.4, 0.07, 0.09); },
  /** Carbon fiber does not break: it knocks and rattles. */
  clatter: () => {
    noise(1900, 0.1, 1);
    [0, 0.13, 0.23, 0.3, 0.35, 0.39].forEach((t, i) => tone('triangle', 760 - i * 25, 420, 0.07, 0.3 / (i + 1), t));
  },
  /** A safety device strikes. */
  zap: () => { tone('square', 1200, 90, 0.3, 0.2); noise(2600, 0.25, 1); },
  /** Emergency machine off: a slam, and all the motors run down. */
  emo: () => { tone('sine', 150, 50, 0.2, 1); noise(700, 0.15, 1); tone('sawtooth', 520, 40, 1.1, 0.16, 0.08); },
  lock: () => [660, 880, 1320].forEach((f, i) => tone('square', f, f, 0.09, 0.09, i * 0.09)),
  /** Everything powers down at once. */
  killall: () => { tone('square', 990, 990, 0.08, 0.15); tone('sawtooth', 700, 28, 1.3, 0.3, 0.1); tone('sine', 120, 26, 1, 1, 0.1); },
  /** A zombie passes the ionizer. */
  ion: () => tone('sine', 2400, 1300, 0.22, 0.05),
  /** A mallet hits the ionizer, and the ionizer gives up: a crash, and its hum runs down. */
  clang: () => { tone('square', 430, 390, 0.3, 0.1); tone('triangle', 1130, 1050, 0.45, 0.16); noise(2400, 0.08, 0.7); },
  fuse: () => { noise(3200, 0.5, 1.4); tone('square', 1700, 60, 0.35, 0.18); tone('sawtooth', 620, 45, 1.2, 0.18, 0.15); },
  /** A tile of the floor or the ceiling flips open. */
  hatch: () => { noise(1300, 0.12, 0.8); tone('square', 210, 95, 0.16, 0.12); tone('triangle', 640, 380, 0.12, 0.12, 0.1); },
  bounce: () => tone('sine', 1500, 2700, 0.16, 0.25),
  /** The move to the next node: a rising run of ticks while everything shrinks, then a fanfare after `at` seconds. Returns what silences it. */
  shrink: (at: number) => {
    if (!ctx) return () => {};
    const bus = ctx.createGain();
    bus.connect(master);
    // Faster and higher, like what is on screen.
    for (let t = 0; t < at - 0.1; t += 0.24 - 0.17 * (t / at)) tone('square', 220 * 6 ** (t / at), 180 * 6 ** (t / at), 0.06, 0.06, t, bus);
    tone('sine', 110, 880, at, 0.08, 0, bus);
    tone('sine', 150, 50, 0.3, 0.8, at, bus);
    [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, i === 3 ? 0.9 : 0.2, 0.18, at + 0.08 + i * 0.1, bus));
    return () => bus.disconnect();
  },
  buy: () => { tone('sine', 1046, 1046, 0.12, 0.18); tone('sine', 1568, 1568, 0.35, 0.18, 0.09); },
  /** An achievement. */
  award: () => [784, 988, 1175, 1568].forEach((f, i) => tone('triangle', f, f, 0.4, 0.16, i * 0.09)),
  alarm: () => { for (let i = 0; i < 3; i++) tone('square', 520, 390, 0.28, 0.07, i * 0.36); },
  over: () => {
    tone('sine', 95, 38, 0.6, 0.9);
    [440, 415, 349, 330, 220].forEach((f, i) => {
      tone('triangle', f, f * 0.985, 1.5, 0.16, 0.5 + i * 0.5);
      tone('sine', f / 2, f / 2, 1.7, 0.14, 0.5 + i * 0.5);
    });
  },
  shatter: () => {
    noise(5200, 0.5, 1.3);
    for (let i = 0; i < 26; i++) {
      const f = 1800 + Math.random() * 5200;
      tone('sine', f, f * 0.97, 0.1 + Math.random() * 0.35, 0.09, Math.random() ** 2 * 1.1);
    }
  },
};
