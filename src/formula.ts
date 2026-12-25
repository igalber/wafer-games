/* Formulas and units must keep their small letters, as GaN, keV, nm and mm, but the font of the titles has only capitals. So they get the other font, and the 2 of LN2 goes down. */

const FORMULA = /(GaN|AlTiC|SiC|LN2|\d+ (?:keV|nm|mm)|\b(?:Cu|Mo|W)\b)/;

/** Replaces the text of an element, with the formulas in it marked. */
export function write(e: HTMLElement, text: string) {
  e.replaceChildren(...text.split(FORMULA).map((part, i) => {
    if (i % 2 === 0) return part;
    const f = document.createElement('span'), [, letters, digits] = part.match(/^(.*?)(\d*)$/)!;
    f.className = 'formula';
    f.append(letters);
    if (digits) f.append(Object.assign(document.createElement('sub'), { textContent: digits }));
    return f;
  }));
  return e;
}
