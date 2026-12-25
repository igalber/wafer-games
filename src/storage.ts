/* What the browser keeps between visits. */

export function readNumber(key: string) {
  try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
}
export function saveNumber(key: string, value: number) {
  try { localStorage.setItem(key, String(value)); } catch { /* storage may be blocked */ }
}
