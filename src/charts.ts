/* The charts of the statistics page, drawn as SVG. Names in them may have been sent by anyone, so they only ever go into textContent. */

export interface Series { name: string; /** A custom property of stats.css. */ color: string; values: (number | null)[] }
export interface Chart {
  kind: 'stacked' | 'grouped' | 'line';
  /** What it shows, for screen readers. */
  about: string;
  /** Under the axis, one for each place. */
  labels: string[];
  /** The heading of the tooltip, if it is not the label. */
  names?: string[];
  series: Series[];
  /** Writes a value. */
  text: (n: number) => string;
  /** The values are seconds: the axis is in minutes or hours. */
  time?: boolean;
  /** Another line of the tooltip. */
  more?: (i: number) => string;
  /** False when the sum of a stack says nothing. */
  total?: boolean;
  /** The top of the axis, if it is not to follow the values. */
  top?: number;
}

const HEIGHT = 200, TOP = 10, BOTTOM = 24;

function svg(tag: string, attributes: Record<string, string | number>, text = '') {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, String(v));
  e.textContent = text;
  return e as SVGElement;
}
function html(tag: string, name = '', text = '') {
  const e = document.createElement(tag);
  if (name) e.className = name;
  e.textContent = text;
  return e;
}
/** The marks of the axis: 1, 2 or 5 times a power of ten apart, about four of them, and never less than one apart. */
function ticks(most: number) {
  const rough = Math.max(most / 4, 1), power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough * 0.999)!;
  // The axis ends at or above the greatest value.
  return Array.from({ length: Math.ceil(most / step - 1e-6) + 1 }, (_, i) => i * step);
}
/** A column with a round top, or a plain one inside a stack. */
function column(x: number, y: number, w: number, h: number, round: boolean) {
  const r = round ? Math.min(4, w / 2, h) : 0;
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** One tooltip for the page. */
let tip: HTMLElement | null = null;
function showTip(title: string, lines: [string, string, string?][], more: string, x: number, y: number) {
  tip ??= document.body.appendChild(html('div', 'tip'));
  tip.replaceChildren(html('strong', '', title), ...lines.map(([name, value, color]) => {
    const line = html('div'), mark = html('i');
    if (color) mark.style.background = `var(${color})`; else mark.hidden = true;
    line.append(mark, html('b', '', value), name);
    return line;
  }));
  if (more) tip.append(html('small', '', more));
  tip.hidden = false;
  const { width, height } = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, x + 14 + width > innerWidth - 8 ? x - 14 - width : x + 14)}px`;
  tip.style.top = `${Math.max(8, Math.min(y - height / 2, innerHeight - height - 8))}px`;
}
export function hideTip() { if (tip) tip.hidden = true; }
addEventListener('scroll', hideTip, { capture: true, passive: true });

const redraw = new ResizeObserver((all) => { for (const { target } of all) (target as Drawn).redraw?.(); });
type Drawn = Element & { redraw?: () => void };

/** The chart, as wide as its place; the tooltip follows the pointer, a finger, or the arrow keys. */
export function drawChart(chart: Chart) {
  const box = html('figure'), { series, labels, kind } = chart, n = labels.length;
  if (series.length > 1) {
    const legend = html('figcaption');
    for (const s of series) {
      const name = html('span', '', s.name), mark = html('i', kind === 'line' ? 'line' : '');
      mark.style.background = `var(${s.color})`;
      name.prepend(mark);
      legend.append(name);
    }
    box.append(legend);
  }
  const place = html('div', 'plot') as HTMLElement & Drawn;
  box.append(place);
  const total = (i: number) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0);
  const all = kind === 'stacked' ? labels.map((_, i) => total(i)) : series.flatMap((s) => s.values.map((v) => v ?? 0));
  const most = chart.top ?? Math.max(...all, 0), unit = !chart.time ? 1 : most > 7200 ? 3600 : 60;
  const marks = ticks(most / unit).map((m) => m * unit), mark = (m: number) => (chart.time ? `${m / unit} ${unit === 60 ? 'min' : 'h'}` : chart.text(m)), top = marks[marks.length - 1] || 1;
  let width = 0, at = -1;

  place.redraw = () => {
    if (!place.clientWidth || place.clientWidth === width) return;
    width = place.clientWidth;
    const left = 12 + 7 * Math.max(...marks.map((m) => mark(m).length)), slot = (width - left - 4) / n;
    const x = (i: number) => left + (i + 0.5) * slot, y = (v: number) => TOP + (HEIGHT - TOP - BOTTOM) * (1 - v / top);
    const root = svg('svg', { width, height: HEIGHT, role: 'img', 'aria-label': chart.about, tabindex: 0 });
    for (const m of marks) root.append(svg('line', { x1: left, x2: width, y1: y(m), y2: y(m), class: 'grid' }), svg('text', { x: left - 6, y: y(m) + 4, 'text-anchor': 'end' }, mark(m)));
    // As many labels as fit; the last one of all always tells where the axis ends.
    const every = Math.ceil((7 * Math.max(...labels.map((l) => l.length)) + 10) / slot);
    labels.forEach((l, i) => {
      if ((n - 1 - i) % every) return;
      const half = l.length * 3.5;
      root.append(svg('text', { x: Math.min(Math.max(x(i), half), width - half), y: HEIGHT - 6, 'text-anchor': 'middle' }, l));
    });
    const cross = kind === 'line' ? svg('line', { y1: TOP, y2: HEIGHT - BOTTOM, class: 'cross', visibility: 'hidden' }) : svg('rect', { y: TOP, width: slot, height: HEIGHT - TOP - BOTTOM, class: 'slot', visibility: 'hidden' });
    root.append(cross);

    if (kind === 'line') for (const s of series) {
      const points = s.values.flatMap((v, i) => (v === null ? [] : [[x(i), y(v)]]));
      if (!points.length) continue;
      const path = `M${points.map((p) => p.join()).join('L')}`, style = `--c: var(${s.color})`;
      root.append(svg('path', { d: `${path}V${y(0)}H${points[0][0]}Z`, class: 'area', style }), svg('path', { d: path, class: 'path', style }));
      if (slot >= 16 || points.length === 1) for (const [cx, cy] of points) root.append(svg('circle', { cx, cy, r: 4, class: 'dot', style }));
    } else for (let i = 0; i < n; i++) {
      const room = slot > 6 ? slot - Math.max(2, slot * 0.25) : slot * 0.9, shown = series.filter((s) => s.values[i]);
      const each = Math.min(24, kind === 'grouped' ? (room - 2 * (series.length - 1)) / series.length : room);
      let sum = 0;
      series.forEach((s, k) => {
        const v = s.values[i];
        if (!v) return;
        const last = kind === 'grouped' || s === shown[shown.length - 1];
        const from = kind === 'grouped' ? 0 : sum, start = kind === 'grouped' ? x(i) + (k - series.length / 2) * (each + 2) + 1 : x(i) - each / 2;
        sum += v;
        // The gap between the parts of a stack is taken from the upper end of the lower one.
        const high = y(from + v) + (last ? 0 : 2), h = Math.max(y(from) - high, last ? 1 : 0);
        if (h > 0) root.append(svg('path', { d: column(start, y(from) - h, each, h, last), class: 'bar', style: `--c: var(${s.color})` }));
      });
    }

    const show = (i: number, px?: number, py?: number) => {
      at = Math.min(Math.max(i, 0), n - 1);
      if (kind === 'line') { cross.setAttribute('x1', String(x(at))); cross.setAttribute('x2', String(x(at))); } else cross.setAttribute('x', String(x(at) - slot / 2));
      cross.setAttribute('visibility', 'visible');
      const r = root.getBoundingClientRect();
      const lines = series.filter((s) => s.values[at] !== null && s.values[at] !== undefined).map((s): [string, string, string?] => [s.name, chart.text(s.values[at]!), series.length > 1 ? s.color : undefined]);
      if (kind === 'stacked' && chart.total !== false && lines.length > 1) lines.push(['Total', chart.text(total(at))]);
      showTip(chart.names?.[at] ?? labels[at], lines, chart.more?.(at) ?? '', px ?? r.left + x(at), py ?? r.top + HEIGHT / 2);
    };
    const hide = () => { cross.setAttribute('visibility', 'hidden'); hideTip(); };
    const point = (e: PointerEvent) => show(Math.floor((e.clientX - root.getBoundingClientRect().left - left) / slot), e.clientX, e.clientY);
    root.addEventListener('pointermove', point as EventListener);
    root.addEventListener('pointerdown', point as EventListener);
    root.addEventListener('pointerleave', hide);
    root.addEventListener('focus', () => { if (root.matches(':focus-visible')) show(at < 0 ? n - 1 : at); });
    root.addEventListener('blur', hide);
    root.addEventListener('keydown', ((e: KeyboardEvent) => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!by) return;
      e.preventDefault();
      show(at < 0 ? n - 1 : at + by);
    }) as EventListener);
    place.replaceChildren(root);
  };
  redraw.observe(place);
  return box;
}

/** Rows of cells, the darker the fewer. */
export function drawGrid(about: string, rows: string[], columns: string[], values: number[][], text: (n: number) => string) {
  const box = html('figure'), grid = html('div', 'grid'), most = Math.max(...values.flat());
  grid.setAttribute('role', 'img');
  grid.setAttribute('aria-label', about);
  rows.forEach((row, r) => {
    grid.append(html('span', '', row.slice(0, 3)));
    columns.forEach((name, c) => {
      const cell = html('i'), v = values[r][c];
      if (v) cell.dataset.level = String(Math.ceil((v / most) * 5));
      const show = (e: PointerEvent) => showTip(`${row}, ${name}`, [['', text(v)]], '', e.clientX, e.clientY);
      cell.addEventListener('pointermove', show);
      cell.addEventListener('pointerdown', show);
      cell.addEventListener('pointerleave', hideTip);
      grid.append(cell);
    });
  });
  grid.append(html('span'), ...columns.map((c, i) => html('span', 'hour', i % 6 ? '' : c)));
  box.append(grid);
  return box;
}
/** Stops watching the charts inside, before they are thrown away. */
export function forget(inside: Element) {
  hideTip();
  for (const place of inside.querySelectorAll('.plot')) redraw.unobserve(place);
}
