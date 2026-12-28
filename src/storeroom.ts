import { element } from './achievements';
import { sfx } from './audio';
import { SHOTS, STOCK, STOCK_IDS, type StockId, type SupplyId, TRACKS } from './balance';
import { write } from './formula';
import { ICONS } from './icons';
import { gb, progress } from './progress';
import { $ } from './dom';

/* The storeroom, next to the upgrades on a large screen and in a dialog on others: FOUPs of special wafers and supplies for the weapons, bought before a run and kept. What they cost and how many there may be is in `STOCK`. */

const dialog = $('stock') as HTMLDialogElement, button = $('open-stock'), list = $('stock-list');
const shelf = $('shelf'), body = $('stock-body');
/** Room for it next to the web; the same in style.css. */
const wide = matchMedia('(min-width: 1100px) and (min-height: 600px)');
let bought = () => {};
/** The last purchase. A click on the same button this soon after it, in ms, is the second one of a double click: by then the button offers the next one, and nothing can be given back. */
let last = { id: '', at: 0 };
const TWICE = 400;

const known = () => STOCK_IDS.filter((id) => progress.level(id));
const USES: Record<SupplyId, string> = { laser: 'laser shots', xray: 'X-ray shots', cryo: 'deep chills' };
const useOf = (id: StockId) => (id in SHOTS ? `${SHOTS[id as SupplyId]} ${USES[id as SupplyId]}` : `${TRACKS[id].gives[progress.level(id) - 1]}`);

/** The slider goes from none to the quota. Up to its handle: what there is, and what the button would add. It cannot go below the one, nor beyond what the RAM pays for. */
function row(id: StockId) {
  const { name } = STOCK[id], price = progress.price(STOCK[id].price), own = progress.stock(id), most = progress.quota(id), room = progress.fits(id, most);
  const li = element('li'), text = element('div'), status = element('span', `${own} of ${most}`, 'owned');
  const slider = element('input') as HTMLInputElement, buy = element('button') as HTMLButtonElement;
  li.dataset.id = id;
  li.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[id]}"/></svg>`;
  Object.assign(slider, { type: 'range', min: '0', max: String(most), step: '1', disabled: !room });
  slider.setAttribute('aria-label', `${name}: how many to own`);
  slider.style.setProperty('--own', String(own / most));
  buy.type = 'button';
  buy.disabled = !room;
  let n = 0;
  const set = (more: number) => {
    n = Math.max(0, Math.min(room, more));
    slider.value = String(own + n);
    slider.style.setProperty('--to', String((own + n) / most));
    slider.setAttribute('aria-valuetext', `${own + n} of ${most}`);
    const wanted = n || 1; // Without enough RAM it shows what one costs.
    buy.disabled = !n;
    buy.replaceChildren(own >= most ? 'Full' : `+${wanted}`, ...(own >= most ? [] : [element('small', gb(wanted * price))]));
    buy.setAttribute('aria-label', own >= most ? `${name}: quota reached` : `Buy ${wanted} ${name}, ${gb(wanted * price)}`);
  };
  set(1); // So that one tap on the button buys one.
  slider.addEventListener('input', () => {
    set(Number(slider.value) - own);
    last.id = ''; // The next click is for what was chosen now.
  });
  buy.addEventListener('click', (e) => {
    if (last.id === id && e.timeStamp - last.at < TWICE) return;
    if (!progress.restock(id, n)) return draw(); // The RAM has just been spent in another tab.
    last = { id, at: e.timeStamp };
    sfx.buy();
    draw();
    bought();
    (list.querySelector<HTMLButtonElement>(`[data-id=${id}] button:enabled`) ?? $(wide.matches ? 'run' : 'stock-close')).focus({ preventScroll: true });
  });
  text.append(write(element('b'), name), status, element('p', useOf(id)), slider);
  li.append(text, buy);
  return li;
}
function draw() {
  $('stock-ram').textContent = progress.unlocked ? 'Cheating: all full' : `${gb(progress.ram)} left`;
  list.replaceChildren(...known().map(row));
}

export const storeroom = {
  /** Shows the storeroom, or the button to it, once there is something to stock. */
  offer() {
    const any = known().length > 0;
    if (wide.matches && dialog.open) dialog.close();
    (wide.matches ? shelf : dialog).append(body);
    shelf.hidden = !any || !wide.matches;
    button.hidden = !any || wide.matches;
    if (!shelf.hidden) draw();
  },
  /** Called after each purchase. */
  onBought(then: () => void) { bought = then; },
};
wide.addEventListener('change', () => storeroom.offer());
button.addEventListener('click', () => {
  draw();
  dialog.showModal();
  dialog.scrollTop = 0;
});
$('stock-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // The backdrop.
dialog.addEventListener('keydown', (e) => e.stopPropagation()); // Escape closes the dialog, and must not open the menu too.
