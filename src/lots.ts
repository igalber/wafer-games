import { SILICON, SPECIAL_LOT } from './balance';
import { progress } from './progress';
import { $, markKey } from './stage';
import { blanketLot, dummyLot, mixedLot, plainLot, SPECIAL_KINDS, specialLot, type SpecialKind, type Wafer } from './wafer';

/** What a FOUP brings. */
export type Lot = { wafers: Wafer[]; color: number };
type LotKind = 'silicon' | SpecialKind;

/** Silicon is grey, so that the special ones stand out by the colour of their FOUP. */
const LOOKS: Record<LotKind, { name: string; color: number }> = {
  silicon: { name: 'Silicon', color: 0xc4d2dc },
  explosive: { name: 'GaN', color: 0xff9a1f },
  ricochet: { name: 'AlTiC', color: 0xff5fc8 },
  sic: { name: 'SiC', color: 0x3ddc6a },
  taiko: { name: 'TAIKO', color: 0x35c9f0 },
};
/** The keys that order each kind, by their place on the keyboard, so that they are the same in every language. */
const KEYS: Record<LotKind, string> = { silicon: 'Q', explosive: 'W', ricochet: 'E', sic: 'R', taiko: 'T' };
/** For Olympics: one of every design. */
export const showLot = (): Lot => ({ wafers: mixedLot(), color: 0xffa726 });
/** For Practice: calibration wafers only. */
export const practiceLot = (): Lot => ({ wafers: dummyLot(), color: 0x4fc3f7 });

/** FOUPs left for this run, and the buttons to order them with. Silicon never runs out; of the others there are as many as were bought (see `STOCK`). */
const stock = {} as Record<SpecialKind, number>;
let order: LotKind | null = null;

const bar = $('lots');
const buttons = (['silicon', ...SPECIAL_KINDS] as LotKind[]).map((kind) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.style.setProperty('--c', `#${LOOKS[kind].color.toString(16).padStart(6, '0')}`);
  const left = document.createElement('b'), name = document.createElement('span');
  name.textContent = LOOKS[kind].name;
  button.append(document.createElement('i'), left, name);
  markKey(button, KEYS[kind]);
  button.addEventListener('click', () => {
    lots.order(order === kind ? null : kind);
    button.blur(); // Or the space bar would press it again.
  });
  bar.append(button);
  return { kind, button, left };
});

const unlocked = () => SPECIAL_KINDS.filter((k) => progress.level(k) > 0);
const inStock = (k: LotKind) => k === 'silicon' || stock[k] > 0;

export const lots = {
  /** Without special wafers there is nothing to choose, and the ports order silicon by themselves. */
  get choice() { return unlocked().length > 0; },
  get ordered() { return order; },
  get stock() { return { ...stock }; },
  reset() {
    order = null;
    for (const k of SPECIAL_KINDS) stock[k] = progress.stock(k);
  },
  /** The next free port gets this kind. Until then the order can be changed or taken back. */
  order(kind: LotKind | null) { if (!kind || inStock(kind)) order = kind; },
  /** A key does what a click on its button does, when that can be seen. */
  key(code: string) {
    const pressed = buttons.find(({ kind }) => code === `Key${KEYS[kind]}`);
    if (pressed && !bar.hidden && !pressed.button.hidden) pressed.button.click();
  },
  /** The kind there is most of, or silicon. */
  orderAny() { this.order(unlocked().filter(inStock).sort((a, b) => stock[b] - stock[a])[0] ?? 'silicon'); },
  /** Called by a free port. Returns null while nothing is ordered. */
  take(): Lot | null {
    const kind = this.choice ? order : 'silicon';
    order = null;
    if (!kind) return null;
    const { color } = LOOKS[kind];
    if (kind === 'silicon') {
      const level = progress.level('wafer');
      return { wafers: level > 1 ? plainLot() : blanketLot(SILICON.size[level]), color };
    }
    stock[kind]--;
    return { wafers: specialLot(kind, SPECIAL_LOT[kind][progress.level(kind)]), color };
  },
  /** waiting: a port is free and needs an order. */
  draw(shown: boolean, waiting: boolean) {
    bar.hidden = !shown || !this.choice;
    if (bar.hidden) return;
    bar.classList.toggle('waiting', waiting && !order);
    for (const { kind, button, left } of buttons) {
      const plain = kind === 'silicon';
      button.hidden = !plain && !progress.level(kind);
      button.disabled = !inStock(kind);
      button.setAttribute('aria-pressed', String(order === kind));
      const text = plain ? '∞' : String(stock[kind]);
      if (left.textContent !== text) left.textContent = text;
      button.style.setProperty('--charge', String(plain ? 1 : stock[kind] / Math.max(1, progress.stock(kind))));
    }
  },
};
