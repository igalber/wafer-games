/* The rules for a player name. They are checked where it is typed, and again wherever one arrives, as whoever sends a sync link chooses the name in it.
   The sync cannot check them on the server, as it only gets encrypted saves; the World board does. Imports nothing, so that it can be tested alone. */

export const NAME_LENGTH = 16;

/** Never part of a real name, so refused wherever they stand. */
const ANYWHERE = ['fuck', 'nigger', 'nigga', 'faggot', 'bitch', 'whore', 'asshole', 'arsehole', 'bullshit', 'shithead', 'shitface', 'dickhead', 'cocksuck', 'motherfuck', 'jerkoff', 'penis', 'vagina', 'hitler', 'retard'];
/** Refused only as a word of their own, since names have them inside: Cassandra, Yoshito, Hancock, Slutsky, Scunthorpe. */
const WORDS = ['ass', 'arse', 'shit', 'shitty', 'cunt', 'dick', 'cock', 'cum', 'slut', 'fag', 'twat', 'wank', 'wanker', 'prick', 'pussy', 'tit', 'piss', 'porn', 'rape', 'rapist', 'bastard', 'nazi', 'kike', 'spic', 'chink', 'gook', 'coon', 'paki', 'wog', 'tranny', 'homo'];

/** Digits that are read as letters. */
const LIKE: Record<string, string> = { a: 'a4', b: 'b8', e: 'e3', g: 'g9', i: 'i1', l: 'l1', o: 'o0', s: 's5', t: 't7' };
/** Also finds a word that is stretched (shiiit), spaced out (s.h.i.t) or written with digits (sh1t). */
const pattern = (word: string) => [...word].map((c) => `[${LIKE[c] ?? c}]+`).join("[ ._'-]*");
const REFUSED = new RegExp(`${ANYWHERE.map(pattern).join('|')}|(?<![a-z])(?:${WORDS.map(pattern).join('|')})s?(?![a-z])`);

/** One line. Phones type a curly apostrophe. */
export const tidyName = (s: string) => s.replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
/** What to tell the player about a name that is not accepted; empty when it is, as it is for no name. */
export function nameProblem(name: string) {
  if (!name) return '';
  if (name.length > NAME_LENGTH) return `Use at most ${NAME_LENGTH} characters.`;
  if (!/^[a-z0-9 ._'-]*[a-z][a-z0-9 ._'-]*$/i.test(name)) return 'Use English letters. Digits and spaces are fine too.';
  // BigWord counts as two words.
  if (REFUSED.test(name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())) return 'This nickname did not pass inspection. Please pick another one.';
  return '';
}
/** For a name that was not typed here: no name instead of one against the rules. */
export function acceptName(v: unknown) {
  const name = typeof v === 'string' ? tidyName(v) : '';
  return nameProblem(name) ? '' : name;
}
