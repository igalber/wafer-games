/* Small helpers for the page. */

export const $ = (id: string) => document.getElementById(id)!;

/** Writes on a button which key does the same; it shows on computers. */
export function markKey(button: HTMLElement, key: string) {
  const mark = document.createElement('kbd');
  mark.textContent = key;
  mark.ariaHidden = 'true';
  button.append(mark);
  button.setAttribute('aria-keyshortcuts', key);
}
