let ctx: AudioContext | null = null;
let master: GainNode;
let muted = false;

/** Must first be called from a user gesture. */
export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
  }
  void ctx.resume();
}
export function setMuted(m: boolean) {
  muted = m;
  if (ctx) master.gain.value = m ? 0 : 0.5;
}

function tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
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
  shatter: () => {
    noise(5200, 0.5, 1.3);
    for (let i = 0; i < 26; i++) {
      const f = 1800 + Math.random() * 5200;
      tone('sine', f, f * 0.97, 0.1 + Math.random() * 0.35, 0.09, Math.random() ** 2 * 1.1);
    }
  },
};
