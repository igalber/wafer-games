import { played, real } from './diagnostics';
import { $ } from './stage';

/* The two counters on the menu: wafers shattered and zombies bonked by all players, from functions/api/totals.ts. */

const whole = (v: unknown) => (typeof v === 'number' && v >= 0 && v < 1e15 ? Math.floor(v) : null);
const short = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const text = (n: number) => (n < 1e6 ? n.toLocaleString('en') : short.format(n));

/** As of when the page was opened. */
let all: { shattered: number; bonked: number } | null = null;

/** Adds what was played since the page was opened. Every wafer tossed outside Practice ends up shattered. */
export function showTotals() {
  if (!all) return;
  const now = (...what: string[]) => what.reduce((sum, k) => sum + (played[k] ?? 0), 0);
  $('menu-shattered').textContent = text(all.shattered + now('silicon', 'explosive', 'ricochet', 'sic', 'taiko'));
  $('menu-bonked').textContent = text(all.bonked + now('bonked'));
  $('tally').hidden = false;
}

/** The counters stay hidden when the numbers cannot be had: without a connection, and in development, which has no functions. */
async function load() {
  const answer = await fetch('api/totals');
  if (!answer.ok) return;
  const { shattered, bonked } = Object(await answer.json()) as Record<string, unknown>;
  const s = whole(shattered), b = whole(bonked);
  if (s === null || b === null) return;
  all = { shattered: s, bonked: b };
  showTotals();
}
if (real) load().catch(() => {});
