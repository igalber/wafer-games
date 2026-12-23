import { sfx } from './audio';
import { TREE, type Upgrade } from './balance';
import { gb, nodes, progress } from './progress';
import { $ } from './stage';

/** The upgrade tree shown before every run. */
const panel = $('tree'), branches = $('branches'), detail = $('detail'), buy = $('buy') as HTMLButtonElement;
let chosen: Upgrade = nodes[0];
const buttons = new Map<Upgrade, HTMLButtonElement>();

function el(parent: HTMLElement, tag: string, text = '') {
  const e = document.createElement(tag);
  e.textContent = text;
  parent.append(e);
  return e;
}
for (const branch of TREE) {
  const col = el(branches, 'div');
  el(col, 'h2', branch.name);
  for (const node of branch.nodes) {
    const b = el(col, 'button') as HTMLButtonElement;
    b.type = 'button';
    el(b, 'b', node.name);
    const pips = el(b, 'i');
    pips.setAttribute('aria-hidden', 'true');
    for (const _ of node.levels) el(pips, 's');
    el(b, 'em');
    b.addEventListener('click', () => {
      chosen = node;
      draw();
    });
    buttons.set(node, b);
  }
}
buy.addEventListener('click', () => {
  if (!progress.buy(chosen.id)) return;
  sfx.buy();
  draw();
});

function draw() {
  $('tree-ram').textContent = gb(progress.ram);
  for (const [node, b] of buttons) {
    const level = progress.level(node.id), price = progress.price(node.id), locked = !!progress.blockedBy(node.id);
    b.dataset.state = locked ? 'locked' : price === undefined ? 'full' : progress.canBuy(node.id) ? 'ready' : 'dear';
    b.setAttribute('aria-pressed', String(node === chosen));
    b.querySelectorAll('s').forEach((s, i) => s.classList.toggle('on', i < level));
    b.querySelector('em')!.textContent = locked ? 'Locked' : price === undefined ? 'Full' : gb(price);
  }
  const level = progress.level(chosen.id), next = chosen.levels[level], first = progress.blockedBy(chosen.id);
  detail.replaceChildren();
  el(detail, 'b', chosen.name);
  el(detail, 'p', chosen.about);
  if (level) el(detail, 'p', `Now: ${chosen.levels[level - 1].gives}`);
  if (next) el(detail, 'p', `${level ? 'Next' : 'Gives'}: ${next.gives}`);
  buy.disabled = !progress.canBuy(chosen.id);
  buy.textContent = !next ? 'Fully upgraded'
    : first ? `Needs ${first} first`
    : buy.disabled ? `${gb(next.price - progress.ram)} short`
    : `Buy for ${gb(next.price)}`;
}

export const tree = {
  open() {
    // Start on something affordable, so that the next step is one tap away.
    chosen = nodes.find((n) => progress.canBuy(n.id)) ?? chosen;
    draw();
    panel.hidden = false;
    panel.scrollTop = 0;
  },
  close() { panel.hidden = true; },
  draw,
};
