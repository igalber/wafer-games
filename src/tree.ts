import { checkProgress } from './achievements';
import { sfx } from './audio';
import { NODES, SHRINK_FROM, TRACKS, type TrackId, WEB, type WebNode } from './balance';
import { write } from './formula';
import { ICONS } from './icons';
import { drawMove } from './move';
import { gb, nodes, nodesKnown, progress } from './progress';
import { storeroom } from './storeroom';
import { $ } from './dom';

/** The upgrade web shown before every run: drag to move around, pinch or scroll to zoom. */
const panel = $('tree'), web = $('web'), world = $('world'), links = $('links'), offer = $('offer'), detail = $('detail');
const buy = $('buy') as HTMLButtonElement;

/** Tracks that bring something new to do or to throw, rather than better numbers. */
const FEATURES = new Set<TrackId>(['auto', 'arm', 'explosive', 'ricochet', 'sic', 'taiko', 'cryo', 'laser', 'xray', 'litho', 'emo', 'lock', 'killall', 'ionizer', 'curtain', 'bar', 'mat']);
const ROMAN = ['', '', ' II', ' III', ' IV', ' V', ' VI'];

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
type View = { button: HTMLButtonElement; price: HTMLElement; line: SVGGElement | null };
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
  let line: SVGGElement | null = null;
  if (parent) {
    const p = place.get(parent)!;
    line = document.createElementNS(SVG, 'g');
    // The ink, and the line itself over it.
    for (const layer of ['under', 'over']) {
      const stroke = document.createElementNS(SVG, 'line');
      for (const [k, v] of Object.entries({ class: layer, x1: p.x, y1: p.y, x2: x, y2: y, pathLength: 1 })) stroke.setAttribute(k, String(v));
      line.append(stroke);
    }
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
/** The technology node and the way to the next one. Nobody is told of nodes before `nodesKnown`. */
function drawNode() {
  const next = NODES[progress.node + 1], known = nodesKnown();
  panel.dataset.node = String(progress.node);
  $('tree-node').hidden = !known;
  $('node-name').textContent = known ? NODES[progress.node].name : '';
  $('node-next').textContent = !known || !next || progress.cheating ? '' : progress.shrinkable ? `Ready for ${next.name}` : `Clear wave ${SHRINK_FROM} to move to ${next.name}`;
  drawMove($('shrink-open'));
}
const nameOf = (n: WebNode) => TRACKS[n.track].titles?.[levelOf(n) - 1] ?? TRACKS[n.track].name + ROMAN[levelOf(n)];

function draw() {
  drawNode();
  $('tree-ram').textContent = gb(progress.ram);
  $('tree-count').textContent = progress.unlocked ? 'Cheating: all unlocked' : `${progress.count} of ${nodes.length} unlocked`;
  for (const [n, { button, price, line }] of views) {
    const shown = progress.visible(n), owned = progress.owns(n);
    button.hidden = !shown;
    line?.classList.toggle('shown', shown);
    line?.classList.toggle('owned', owned);
    if (!shown) continue;
    button.dataset.state = owned ? 'owned' : progress.canBuy(n) ? 'ready' : 'dear';
    button.classList.toggle('feature', FEATURES.has(n.track) && levelOf(n) === 1);
    button.setAttribute('aria-pressed', String(n === chosen));
    button.setAttribute('aria-label', `${nameOf(n)}, ${owned ? 'unlocked' : gb(progress.price(n.price))}`);
    price.textContent = owned ? '' : gb(progress.price(n.price));
  }
  storeroom.offer();
  offer.hidden = !chosen;
  if (!chosen) return;
  const track = TRACKS[chosen.track], owned = progress.owns(chosen), level = levelOf(chosen);
  const line = (tag: string, text: string) => {
    return write(document.createElement(tag), text);
  };
  // One short line. What a new thing does is only said once.
  const about = level === 1 && track.about ? `${track.about} ` : '';
  detail.replaceChildren(
    line('b', nameOf(chosen)),
    ...(owned ? [line('i', 'Unlocked')] : FEATURES.has(chosen.track) && level === 1 ? [line('i', 'New')] : []),
    line('p', about + track.gives[level - 1]),
  );
  buy.hidden = owned;
  buy.disabled = !progress.canBuy(chosen);
  const cost = progress.price(chosen.price);
  buy.textContent = buy.disabled ? `${gb(cost - progress.ram)} short` : `Unlock for ${gb(cost)}`;
}
buy.addEventListener('click', () => {
  const n = chosen;
  if (!n) return;
  if (!progress.buy(n)) return draw(); // The RAM has just been spent in another tab.
  sfx.buy();
  checkProgress();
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

storeroom.onBought(draw);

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
  /** Shows what has been earned or bought in another tab. */
  refresh() { if (!panel.hidden) draw(); },
  close() { panel.hidden = true; },
};
