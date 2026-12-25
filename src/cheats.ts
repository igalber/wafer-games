/* The cheat codes. Only slow hashes of them are here, as both this code and the bundle are public: never write a code into the repository, not into a test, a comment or a commit either.
   That keeps the codes from being read, not from being guessed; nothing depends on it, as nothing that is reached with a cheat is saved. */

export const EFFECTS = {
  upgrades: 'every upgrade is unlocked',
  immortal: 'zombies cannot stop the robot',
  wave10: 'runs start at wave 10',
  wave20: 'runs start at wave 20',
} as const;
export type Effect = keyof typeof EFFECTS;
export const isEffect = (v: string): v is Effect => Object.hasOwn(EFFECTS, v);

const HASHES: Record<string, Effect> = {
  '10003e3f091753e546b558b205fb28e5220184635b582766dd21823873d3fcbe': 'upgrades',
  '466926870bed98df31d68eb24a28234e23b7a53cf7998a496de5821faa619c5b': 'immortal',
  '525748ba9a27844a3174a42ba5940267fc12c336400c3c84db7f1777f01a1a89': 'wave10',
  '8034dbe27b465327b87d7aa1f22a6dd475874ac43b5ffffc54cbf6375dc7ed4b': 'wave20',
};

/** Capitals, spaces and punctuation do not matter. */
const tidy = (typed: string) => typed.toLowerCase().replace(/[^a-z0-9]/g, '');
/** So many rounds take a computer a tenth of a second, and make trying out all short codes slow. */
export async function digest(typed: string) {
  const text = new TextEncoder(), key = await crypto.subtle.importKey('raw', text.encode(tidy(typed)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text.encode('wafer-games cheat'), iterations: 1_000_000 }, key, 256);
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}
/** What the code does, or null if there is none like it. */
export async function effectOf(typed: string): Promise<Effect | null> {
  // The tests must not know the codes: in development "test immortal" does it too.
  if (import.meta.env.DEV && typed.startsWith('test ')) return isEffect(typed.slice(5)) ? typed.slice(5) as Effect : null;
  try {
    const hash = await digest(typed);
    return Object.hasOwn(HASHES, hash) ? HASHES[hash] : null;
  } catch { return null; } // Browsers hash only on a secure page, which the game's is.
}
