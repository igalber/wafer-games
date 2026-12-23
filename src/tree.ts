import { sfx } from './audio';
import { TRACKS, type TrackId, WEB, type WebNode, ZOMBIES_ONLY } from './balance';
import { gb, nodes, progress } from './progress';
import { $ } from './stage';

/** The upgrade web shown before every run: drag to move around, pinch or scroll to zoom. */
const panel = $('tree'), web = $('web'), world = $('world'), links = $('links'), offer = $('offer'), detail = $('detail');
const buy = $('buy') as HTMLButtonElement;

/** 24 x 24 line drawings. */
const ICONS: Record<TrackId, string> = {
  port: 'M4 20h16M7 20V8h10v12M7 11h10M7 14h10M7 17h10M10 8V5h4v3',
  hoist: 'M3 4h18M9 4v5M15 4v5M7 9h10v6H7zM12 17v4M9 19l3 3 3-3',
  auto: 'M20 12a8 8 0 1 1-2.5-5.8M18 2v5h-5M9 12l2 2 4-4',
  servo: 'M5 20h6M8 20v-6M8 14l5-7M13 7l6 3M8 14m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M13 7m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  toss: 'M9 12a6 3 0 1 0 12 0a6 3 0 1 0-12 0M2 8h6M1 12h5M2 16h6',
  arm: 'M12 21v-7M12 14L6 9M12 14l6-5M6 9V3M18 9V3M4 3h4M16 3h4M8 21h8',
  align: 'M12 12m-6 0a6 6 0 1 0 12 0a6 6 0 1 0-12 0M12 2v6M12 16v6M2 12h6M16 12h6',
  yield: 'M4 7h16v9H4zM7 16v3M11 16v3M15 16v3M8 10v3M12 10v3M16 10v3',
  explosive: 'M12 2l2 6 5-3-2 5 5 2-5 2 2 5-5-3-2 6-2-6-5 3 2-5-5-2 5-2-2-5 5 3z',
  blast: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
  ricochet: 'M3 5l6 13 5-10 6 9M20 11v6h-6',
  sic: 'M12 2l8 7-8 13L4 9zM4 9h16M9 9l3 13 3-13',
  cryo: 'M12 2v20M3.5 7l17 10M20.5 7l-17 10M9 3l3 3 3-3M9 21l3-3 3 3',
  laser: 'M2 9h7v6H2zM9 12h13M18 8l4 4-4 4',
  xray: 'M3 10h5v4H3zM8 10L21 3M8 14l13 7M12 12h9',
  curtain: 'M4 3v18M20 3v18M4 6h16M4 10h16M4 14h16M4 18h16',
  bar: 'M4 21V8M20 21V8M2 9h20v5H2zM8 9l-3 5M14 9l-3 5M20 9l-3 5',
  mat: 'M6 8h12l4 11H2zM12 2l-2 4h4l-2 4',
  killall: 'M5 11a7 7 0 1 1 14 0v4h-3v4H8v-4H5zM9 10v2M15 10v2M11 19v-3M13 19v-3',
  ionizer: 'M2 4h20v4H2zM6 11v3M12 11v3M18 11v3M9 16v3M15 16v3M7.5 17.5h3M13.5 17.5h3',
  litho: 'M7 2h10v4H7zM9 6L5 19M15 6l4 13M3 19h18v3H3zM12 9v7',
};
/** Tracks that bring something new to do or to throw, rather than better numbers. */
const FEATURES = new Set<TrackId>(['auto', 'arm', 'explosive', 'ricochet', 'sic', 'cryo', 'laser', 'xray', 'litho', 'killall', 'ionizer', 'curtain', 'bar', 'mat']);
const ROMAN = ['', '', ' II', ' III', ' IV'];

/* ---------- Layout: rings around the first node, each branch getting room for what grows out of it ---------- */

const RING = 116;
const place = new Map<WebNode, { x: number; y: number }>();
const weight = (n: WebNode, depth: number): number =>
  Math.max(4 / Math.max(1, depth), n.next.reduce((s, c) => s + weight(c, depth + 1), 0));
(function arrange(n: WebNode, depth: number, from: number, to: number) {
  const a = (from + to) / 2, r = depth * RING + (depth ? ((nodes.indexOf(n) * 7) % 3 - 1) * 9 : 0);
  place.set(n, { x: Math.cos(a) * r, y: Math.sin(a) * r });
  const all = n.next.reduce((s, c) => s + weight(c, depth + 1), 0);
  let at = from;
  for (const c of n.next) {
    const span = ((to - from) * weight(c, depth + 1)) / all;
    arrange(c, depth + 1, at, at + span);
    at += span;
  }
})(WEB, 0, -Math.PI * 1.5, Math.PI * 0.5);

const SVG = 'http://www.w3.org/2000/svg';
type View = { button: HTMLButtonElement; price: HTMLElement; line: SVGLineElement | null };
const views = new Map<WebNode, View>();
function build(n: WebNode, parent?: WebNode) {
  const { x, y } = place.get(n)!;
  const button = document.createElement('button');
  button.type = 'button';
  button.style.left = `${x}px`;
  button.style.top = `${y}px`;
  const icon = document.createElementNS(SVG, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ICONS[n.track]);
  icon.append(path);
  const price = document.createElement('em');
  button.append(icon, price);
  button.addEventListener('click', () => {
    chosen = n;
    draw();
  });
  // Reached with the keyboard: bring it into view.
  button.addEventListener('focus', () => { if (button.matches(':focus-visible')) show([n]); });
  world.append(button);
  let line: SVGLineElement | null = null;
  if (parent) {
    const p = place.get(parent)!;
    line = document.createElementNS(SVG, 'line');
    for (const [k, v] of Object.entries({ x1: p.x, y1: p.y, x2: x, y2: y, pathLength: 1 })) line.setAttribute(k, String(v));
    links.append(line);
  }
  views.set(n, { button, price, line });
  for (const c of n.next) build(c, n);
}
build(WEB);

/* ---------- Content ---------- */

let chosen: WebNode | null = null;
/** The level this node stands for: the next one of its track, or the one it gave. */
function levelOf(n: WebNode) {
  if (!progress.owns(n)) return progress.level(n.track) + 1;
  return nodes.filter((o) => o.track === n.track && progress.owns(o)).indexOf(n) + 1;
}
const nameOf = (n: WebNode) => TRACKS[n.track].name + ROMAN[levelOf(n)];

function draw() {
  $('tree-ram').textContent = gb(progress.ram);
  $('tree-count').textContent = `${progress.count} of ${nodes.length} unlocked`;
  for (const [n, { button, price, line }] of views) {
    const shown = progress.visible(n), owned = progress.owns(n);
    button.hidden = !shown;
    line?.classList.toggle('shown', shown);
    line?.classList.toggle('owned', owned);
    if (!shown) continue;
    button.dataset.state = owned ? 'owned' : progress.canBuy(n) ? 'ready' : 'dear';
    button.classList.toggle('feature', FEATURES.has(n.track) && levelOf(n) === 1);
    button.setAttribute('aria-pressed', String(n === chosen));
    button.setAttribute('aria-label', `${nameOf(n)}, ${owned ? 'unlocked' : gb(n.price)}`);
    price.textContent = owned ? '' : gb(n.price);
  }
  offer.hidden = !chosen;
  if (!chosen) return;
  const track = TRACKS[chosen.track], owned = progress.owns(chosen), level = levelOf(chosen);
  const line = (tag: string, text: string) => {
    const e = document.createElement(tag);
    e.textContent = text;
    return e;
  };
  detail.replaceChildren(
    line('b', nameOf(chosen)),
    line('i', owned ? 'Unlocked' : FEATURES.has(chosen.track) && level === 1 ? 'New feature' : 'Improvement'),
    line('p', track.about),
    line('p', `${track.gives[level - 1]}. ${ZOMBIES_ONLY.has(chosen.track) ? 'Zombie attack only' : 'Counts in every mode'}.`),
  );
  buy.hidden = owned;
  buy.disabled = !progress.canBuy(chosen);
  buy.textContent = buy.disabled ? `${gb(chosen.price - progress.ram)} short` : `Unlock for ${gb(chosen.price)}`;
}
buy.addEventListener('click', () => {
  const n = chosen;
  if (!n || !progress.buy(n)) return;
  sfx.buy();
  n.next.forEach((c, i) => {
    const { button, line } = views.get(c)!;
    for (const e of [button, line!]) {
      e.style.animationDelay = `${0.12 * i}s`;
      e.classList.add('fresh');
    }
  });
  draw();
  if (n.next.length) {
    sfx.chime();
    show([n, ...n.next]);
  }
});

/* ---------- Moving around ---------- */

const MIN = 0.35, MAX = 1.6;
let x = 0, y = 0, scale = 1;
function apply(smooth: boolean) {
  // Always keep some of the web on screen.
  const lim = Math.max(...nodes.filter((n) => progress.visible(n)).map((n) => Math.hypot(place.get(n)!.x, place.get(n)!.y))) * scale;
  x = Math.max(-lim, Math.min(lim, x));
  y = Math.max(-lim, Math.min(lim, y));
  world.classList.toggle('smooth', smooth);
  world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
}
/** Shows everything found so far if it stays readable at that size, otherwise at least the given nodes. */
function show(focus: WebNode[], smooth = true) {
  if (!web.clientWidth) return; // Behind the menu.
  const fit = (list: WebNode[]) => {
    const px = list.map((n) => place.get(n)!.x), py = list.map((n) => place.get(n)!.y);
    const [l, r, t, b] = [Math.min(...px), Math.max(...px), Math.min(...py), Math.max(...py)];
    return { cx: (l + r) / 2, cy: (t + b) / 2, s: Math.min(web.clientWidth / (r - l + 100), web.clientHeight / (b - t + 120), 1.25) };
  };
  let f = fit(nodes.filter((n) => progress.visible(n)));
  if (f.s < 0.75) {
    f = fit(focus);
    f.s = Math.min(f.s, 0.9);
  }
  scale = Math.max(MIN, f.s);
  x = -f.cx * scale;
  y = -f.cy * scale;
  apply(smooth);
}
/** Zooms by a factor around a point on screen. */
function zoom(factor: number, sx: number, sy: number) {
  const box = web.getBoundingClientRect();
  const px = sx - box.left - box.width / 2, py = sy - box.top - box.height / 2;
  const to = Math.max(MIN, Math.min(MAX, scale * factor)), k = to / scale;
  x = px - (px - x) * k;
  y = py - (py - y) * k;
  scale = to;
}
const fingers = new Map<number, { x: number; y: number }>();
let dragged = 0;
web.addEventListener('pointerdown', (e) => {
  if (!fingers.size) dragged = 0;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
});
// On the window, so that a drag may leave the web without capturing the pointer, which would swallow taps on nodes.
addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const dx = e.clientX - f.x, dy = e.clientY - f.y;
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) {
    const before = Math.hypot(f.x - other.x, f.y - other.y), after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    x += dx / 2;
    y += dy / 2;
    if (before > 0) zoom(after / before, (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
  } else {
    x += dx;
    y += dy;
  }
  dragged += Math.hypot(dx, dy);
  f.x = e.clientX;
  f.y = e.clientY;
  apply(false);
});
for (const type of ['pointerup', 'pointercancel'] as const) addEventListener(type, (e) => fingers.delete(e.pointerId));
// The end of a drag is not a tap on the node under it.
web.addEventListener('click', (e) => { if (dragged > 10 && e.detail) e.stopPropagation(); }, { capture: true });
web.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
  apply(false);
}, { passive: false });
web.addEventListener('scroll', () => web.scrollTo(0, 0)); // Focus must not scroll what the transform moves.
addEventListener('resize', () => { if (!panel.hidden) show(chosen ? [chosen] : [WEB], false); });

export const tree = {
  open() {
    // Offer something affordable, else the cheapest one still ahead.
    const ahead = nodes.filter((n) => progress.visible(n) && !progress.owns(n)).sort((a, b) => a.price - b.price);
    chosen = ahead[0] ?? null;
    fingers.clear();
    for (const { button, line } of views.values()) for (const e of [button, line]) e?.classList.remove('fresh');
    draw();
    panel.hidden = false;
    show([chosen ?? WEB], false);
  },
  close() { panel.hidden = true; },
};
