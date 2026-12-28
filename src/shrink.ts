import { sfx } from './audio';
import { NODES } from './balance';

/* The move to the next technology node: one shot, drawn on a canvas over the whole page. An endless plane of transistors, which get smaller and denser while the number counts down, then confetti. A tap or Escape skips it. It runs on its own clock, as the game's tweens are cancelled by `reset`. */

// `far` is what the floor and everything on it average to from afar. In the order of NODES; the sky colours are those of `#tree` in style.css.
const LOOK = [
  { sky: ['#2b77cf', '#2568ba'], floor: '#1d549b', far: '#7f8378' },
  { sky: ['#7a4fc9', '#6b42b5'], floor: '#553294', far: '#8a7c77' },
].map((look, i) => ({ nm: parseInt(NODES[i].name), ...look }));
type Look = typeof LOOK[number];

const INK = '#10161c', YELLOW = '#ffc93a';
const SHOUT = "Bangers, 'Arial Black', sans-serif", PLAIN = 'Rubik, sans-serif';
/** Seconds: the shrinking, the new colour, confetti with the last number, the fade, the end. */
const SHRUNK = 3.8, SPREAD = 2.7, PARTY = 3.7, FADE = 5.4, END = 6;
/** With reduced motion: a short fade to the new colour and number. */
const CALM = { from: 0.35, to: 0.85, fade: 1.3, end: 1.6 };
/** A click this soon after the start is the second one of a double click on the button that started it. */
const TWICE = 400;
/* A view of 680 by 400, scaled to the screen: focal length, height of the camera, spacing of the transistors at both ends. */
const F = 400, EYE = 100, WIDE = 150, DENSE = 13;
/** Rows thinner than this are left to the colour of the floor. */
const THIN = 2.2;
/** The least spacing on screen, in pixels, at which the blocks get sides. */
const SIDES = 28;
/** Nothing is drawn nearer than this, which is below the screen anyway. */
const NEAR = 30;

// The two yellow pads and the white gate between them, in spacings: x from and to, z from and to, height, and the colours of top, front and side.
const PADS = { z0: 0, z1: 0.5, h: 0.09, colours: [YELLOW, '#c98f12', '#e0a41f'] };
const GATE = { x0: -0.11, x1: 0.11, z0: -0.08, z1: 0.58, h: 0.3, colours: ['#fff', '#b9c7d6', '#93a6ba'] };
const PAD_IN = 0.13, PAD_OUT = 0.4;

const clamp = (k: number) => Math.max(0, Math.min(1, k));
const smooth = (k: number) => { const c = clamp(k); return c * c * (3 - 2 * c); };

type Piece = { x: number; wait: number; fall: number; sway: number; turn: number; size: number; colour: string };
const confetti = (colour: string): Piece[] => Array.from({ length: 180 }, (_, i) => ({
  x: Math.random(), wait: Math.random() * 0.6, fall: 0.35 + Math.random() * 0.65, sway: Math.random() * 6.3,
  turn: 3 + Math.random() * 7, size: 9 + Math.random() * 9, colour: [YELLOW, '#fff', '#e8262f', '#3ddc6a', colour][i % 5],
}));

/** The comic rays with their halftone, painted once for each node and size of the screen. */
function sky(look: Look, width: number, height: number, ratio: number, cy: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const c = canvas.getContext('2d')!;
  c.scale(ratio, ratio);
  c.fillStyle = look.sky[1];
  c.fillRect(0, 0, width, height);
  c.fillStyle = look.sky[0];
  const r = Math.hypot(width, height), step = Math.PI / 10;
  for (let a = 0.09; a < Math.PI * 2; a += step) {
    c.beginPath();
    c.moveTo(width / 2, cy);
    c.arc(width / 2, cy, r, a, a + step / 2);
    c.fill();
  }
  c.fillStyle = '#10161c33';
  c.beginPath();
  for (let y = 6; y < height; y += 13) for (let x = 6; x < width; x += 13) {
    c.moveTo(x + 2.5, y);
    c.arc(x, y, 2.5, 0, Math.PI * 2);
  }
  c.fill();
  return canvas;
}

function show(from: number, to: number) {
  const a = LOOK[from], b = LOOK[to];
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A modal dialog lies over everything, takes all taps, and keeps Escape from the game.
  const dialog = document.createElement('dialog'), canvas = document.createElement('canvas');
  dialog.id = 'shrink';
  dialog.setAttribute('aria-label', `Moving to ${b.nm} nm`);
  dialog.append(canvas);
  document.body.append(dialog);
  dialog.showModal();
  const c = canvas.getContext('2d')!;
  const pieces = calm ? [] : confetti(b.sky[0]);

  let width = 0, height = 0, ratio = 1, horizon = 0, s = 1, old: HTMLCanvasElement, next: HTMLCanvasElement;
  function fit() {
    if (width === innerWidth && height === innerHeight) return;
    width = innerWidth;
    height = innerHeight;
    // Sharp, but no more pixels than a phone can fill in time.
    ratio = Math.min(devicePixelRatio, 2, Math.max(1, Math.sqrt(1.8e6 / (width * height))));
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    horizon = Math.round(height * 0.34);
    s = Math.sqrt((width * height) / (680 * 400));
    // Without motion there is no horizon, so the rays meet behind the number.
    const cy = calm ? height / 2 : horizon;
    old = sky(a, width, height, ratio, cy);
    next = sky(b, width, height, ratio, cy);
  }

  /**
   * The floor, and on it the pattern beyond the last rows of blocks: its columns run on to the horizon, where they melt into what they average to.
   * `p` is the spacing, and `edge` how far below the horizon the farthest rows are.
   */
  function ground(look: Look, rays: HTMLCanvasElement, p = 0, edge = 0) {
    c.drawImage(rays, 0, 0, width, height);
    if (calm) return;
    c.fillStyle = look.floor;
    c.fillRect(0, horizon, width, height - horizon);
    // Down to where the rows of blocks cover everything.
    const low = edge * 1.6, pitch = (p * edge) / EYE, mid = width / 2;
    // Enough of them to reach the sides of the screen well up toward the horizon, where the haze takes over.
    const n = Math.ceil(mid / (pitch * 0.45));
    const down = (colour: string, from: number, to: number) => {
      const g = c.createLinearGradient(0, horizon + from, 0, horizon + to);
      g.addColorStop(0, colour);
      g.addColorStop(1, `${colour}00`);
      return g;
    };
    const columns = (colour: string, spans: number[][]) => {
      c.fillStyle = down(colour, edge, low);
      for (let i = -n; i <= n; i++) for (const [x0, x1] of spans) {
        c.beginPath();
        c.moveTo(mid, horizon);
        c.lineTo(mid + (i + x0) * pitch * 1.6, horizon + low);
        c.lineTo(mid + (i + x1) * pitch * 1.6, horizon + low);
        c.fill();
      }
    };
    columns(YELLOW, [[-PAD_OUT, -PAD_IN], [PAD_IN, PAD_OUT]]);
    columns('#e6edf2', [[GATE.x0, GATE.x1]]);
    // Haze, thickest at the horizon.
    c.fillStyle = down(look.far, 0, low);
    c.fillRect(0, horizon, width, low);
    // The gaps between the rows out there, closer and fainter toward the horizon.
    c.fillStyle = look.floor;
    for (let y = edge; y > 4; y *= 0.84) {
      c.globalAlpha = 0.45 * clamp(y / edge);
      c.fillRect(0, horizon + y, width, Math.max(1, y * 0.035));
    }
    c.globalAlpha = 1;
  }

  /** The faces of one kind of block in a row, gathered by colour: they do not overlap, so each colour is one path. */
  function blocks(spans: number[], kind: typeof PADS, p: number, z: number) {
    const z0 = Math.max(NEAR, z + kind.z0 * p), z1 = z + kind.z1 * p, h = kind.h * p, f = s * F;
    if (z1 <= z0) return;
    const near = f / z0, far = f / z1, mid = width / 2;
    const y0 = horizon + EYE * near, y1 = horizon + (EYE - h) * near, y2 = horizon + (EYE - h) * far, y3 = horizon + EYE * far;
    const paint = (colour: string, path: () => void) => {
      c.beginPath();
      path();
      c.fillStyle = colour;
      c.fill();
      c.stroke();
    };
    const quad = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) => {
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
      c.lineTo(cx, cy);
      c.lineTo(dx, dy);
      c.closePath();
    };
    // The side that faces the middle of the screen. Left out where it is too small to be seen, which saves a third of the work.
    if (p * near > SIDES) paint(kind.colours[2], () => {
      for (let i = 0; i < spans.length; i += 2) {
        const x = spans[i] > 0 ? spans[i] : spans[i + 1] < 0 ? spans[i + 1] : null;
        if (x !== null) quad(mid + x * near, y0, mid + x * near, y1, mid + x * far, y2, mid + x * far, y3);
      }
    });
    paint(kind.colours[0], () => {
      for (let i = 0; i < spans.length; i += 2) quad(mid + spans[i] * near, y1, mid + spans[i + 1] * near, y1, mid + spans[i + 1] * far, y2, mid + spans[i] * far, y2);
    });
    paint(kind.colours[1], () => {
      for (let i = 0; i < spans.length; i += 2) c.rect(mid + spans[i] * near, y1, (spans[i + 1] - spans[i]) * near, y0 - y1);
    });
  }

  function plane(p: number, far: number) {
    const last = Math.floor(far / p);
    c.lineJoin = 'round';
    c.strokeStyle = INK;
    for (let j = last; j >= 0; j--) {
      const z = j * p, back = z + GATE.z1 * p;
      if (back <= NEAR) break;
      const n = Math.ceil(((width / 2) * back) / (s * F) / p) + 1;
      // The pads further from the middle lie behind the gates, the nearer ones in front of them.
      const behind: number[] = [], gates: number[] = [], before: number[] = [];
      for (let i = -n; i <= n; i++) {
        const x = i * p, left = [x - PAD_OUT * p, x - PAD_IN * p], right = [x + PAD_IN * p, x + PAD_OUT * p];
        (i < 0 ? behind : before).push(...left);
        (i < 0 ? before : behind).push(...right);
        gates.push(x + GATE.x0 * p, x + GATE.x1 * p);
      }
      c.lineWidth = Math.max(0.5, Math.min(4, ((s * F * p) / Math.max(NEAR, z)) * 0.022));
      // The farthest rows fade into the floor, so that the plane has no edge.
      c.globalAlpha = clamp((far - z) / (0.35 * far));
      blocks(behind, PADS, p, z);
      blocks(gates, GATE, p, z);
      blocks(before, PADS, p, z);
    }
    c.globalAlpha = 1;
    c.fillStyle = INK;
    c.fillRect(0, horizon - 4, width, 8);
  }

  function number(nm: number, y: number, size: number, scale: number) {
    c.save();
    c.translate(width / 2, y);
    c.rotate(-0.035);
    c.scale(scale, scale);
    c.textAlign = 'left';
    c.lineJoin = 'round';
    c.lineWidth = size * 0.17;
    c.strokeStyle = INK;
    c.fillStyle = YELLOW;
    // Bangers has only capitals, so the unit is in Rubik, as `write` puts it in titles.
    const parts = [[`${nm} `, `${size}px ${SHOUT}`], ['nm', `700 ${size * 0.84}px ${PLAIN}`]];
    const widths = parts.map(([text, font]) => {
      c.font = font;
      return c.measureText(text).width;
    });
    let x = -(widths[0] + widths[1]) / 2;
    parts.forEach(([text, font], i) => {
      c.font = font;
      c.strokeText(text, x, size * 0.34);
      c.fillText(text, x, size * 0.34);
      x += widths[i];
    });
    c.restore();
  }

  function party(t: number) {
    c.lineWidth = 1.5;
    c.strokeStyle = INK;
    // Fewer on a small screen.
    const n = Math.min(pieces.length, Math.round((width * height) / 4500));
    for (let i = 0; i < n; i++) {
      const q = pieces[i], u = t - q.wait;
      if (u < 0) continue;
      c.save();
      c.translate(q.x * width + Math.sin(q.sway + u * 3) * 24, -20 + height * (q.fall * u + 0.12 * u * u));
      c.rotate(q.sway + u * q.turn * 0.5);
      c.scale(1, Math.cos(q.sway + u * q.turn));
      c.fillStyle = q.colour;
      c.fillRect(-q.size / 2, -q.size / 3, q.size, q.size * 0.66);
      c.strokeRect(-q.size / 2, -q.size / 3, q.size, q.size * 0.66);
      c.restore();
    }
  }

  function draw(t: number) {
    fit();
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (calm) {
      const k = smooth((t - CALM.from) / (CALM.to - CALM.from)), size = Math.min(width * 0.24, height * 0.24);
      canvas.style.opacity = String(Math.min(clamp(t / 0.2), clamp((CALM.end - t) / (CALM.end - CALM.fade))));
      ground(a, old);
      c.globalAlpha = k;
      ground(b, next);
      c.globalAlpha = 1 - k;
      number(a.nm, height / 2, size, 1);
      c.globalAlpha = k;
      number(b.nm, height / 2, size, 1);
      c.globalAlpha = 1;
      return;
    }
    canvas.style.opacity = String(Math.min(clamp(t / 0.25), clamp((END - t) / (END - FADE))));
    const k = smooth(t / SHRUNK), p = WIDE * (DENSE / WIDE) ** k;
    const far = Math.sqrt((F * EYE * p) / THIN), edge = (s * F * EYE) / far;
    ground(a, old, p, edge);
    // The new colour, a circle that grows from the middle of the horizon.
    const spread = smooth((t - SPREAD) / (SHRUNK - SPREAD));
    if (spread > 0) {
      const r = spread * Math.hypot(width / 2, height - horizon) * 1.02;
      c.save();
      c.beginPath();
      c.arc(width / 2, horizon, r, 0, Math.PI * 2);
      c.clip();
      ground(b, next, p, edge);
      c.restore();
      if (spread < 1) {
        c.beginPath();
        c.arc(width / 2, horizon, r, 0, Math.PI * 2);
        c.lineWidth = 7;
        c.strokeStyle = INK;
        c.stroke();
      }
    }
    plane(p, far);
    const size = Math.min(horizon * 0.62, width * 0.25);
    // It pops: past its size, and back to a little more than before.
    const u = t - PARTY, pop = u < 0 ? 1 : 1 + 0.25 * clamp(u / 0.12) + 0.35 * Math.sin(Math.PI * clamp(u / 0.45));
    number(u < 0 ? Math.max(b.nm + 1, Math.round(a.nm + (b.nm - a.nm) * k)) : b.nm, horizon * 0.52, size, pop);
    if (u > 0) party(u);
  }

  return new Promise<void>((done) => {
    const started = performance.now(), end = calm ? CALM.end : END;
    const quiet = sfx.shrink(calm ? CALM.from : PARTY);
    let frame = 0, over = false;
    function finish() {
      if (over) return;
      over = true;
      cancelAnimationFrame(frame);
      clearTimeout(late);
      dialog.remove();
      done();
    }
    function skip() {
      quiet();
      finish();
    }
    function step() {
      const t = held ?? (performance.now() - started) / 1000;
      if (t >= end) return finish();
      draw(t);
      frame = requestAnimationFrame(step);
    }
    // A page in the background draws no frames, and must not wait for them.
    const late = setTimeout(() => { if (held === null) finish(); }, end * 1000 + 500);
    dialog.addEventListener('click', () => { if (performance.now() - started > TWICE) skip(); });
    dialog.addEventListener('keydown', (e) => {
      e.stopPropagation(); // Escape must not open the menu too.
      if (e.key !== 'Escape') return;
      e.preventDefault();
      skip();
    });
    dialog.addEventListener('cancel', skip);
    step();
  });
}

/** Holds the picture at this many seconds, for screenshots. */
let held: number | null = null;
let running: Promise<void> | null = null;

/** The move that is on screen, if one is; resolves when it is gone. */
export const shrinking = () => running;

/** Shows the move from one node to another, by their indexes. Resolves when it is over or skipped. */
export function playShrink(from: number, to: number): Promise<void> {
  running ??= show(from, to).finally(() => { running = null; });
  return running;
}

if (import.meta.env.DEV) {
  Object.assign(window, { shrink: { play: playShrink, hold(t: number | null) { held = t; } } });
}
