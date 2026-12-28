import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { clean } from '../../src/save';
import { bringOver, type Item, keep, look, read, SAVED } from '../../src/storage';

/* The list of everything that is saved, against the code. Whether what it marks as synced reaches the other devices is in tests/browser/sync.spec.ts. */

const LIST: [string, Item][] = Object.entries(SAVED), NAMES = LIST.map(([, { name }]) => name as string);
const src = new URL('../../src/', import.meta.url);

/** The browser as far as the modules here need it. What is saved are properties, as in a real `localStorage`. */
class Saved {
  [key: string]: unknown;
  getItem(key: string) { return Object.hasOwn(this, key) ? String(this[key]) : null; }
  setItem(key: string, value: string) { this[key] = String(value); }
  removeItem(key: string) { delete this[key]; }
}
let before: [string, PropertyDescriptor | undefined][] = [];
function stub(all: Record<string, unknown>) {
  for (const [name, value] of Object.entries(all)) {
    before.push([name, Object.getOwnPropertyDescriptor(globalThis, name)]);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
}
test.afterEach(() => {
  for (const [name, was] of before.reverse()) {
    if (was) Object.defineProperty(globalThis, name, was);
    else delete (globalThis as any)[name];
  }
  before = [];
});
/** A storage with every item of the list, and more. */
const full = (...more: string[]) => Object.assign(new Saved(), Object.fromEntries([...NAMES, ...more].map((name) => [name, '1'])));

test('all names are taken from the list', () => {
  /** What is no name in the storage, or cannot come from the list. */
  const ALLOWED: Record<string, string[]> = {
    'share.ts': ['wafer-games.png'], // A file.
    'diagnostics.ts': ['wafer-games.', ...[SAVED.player, SAVED.noStats, SAVED.statsKey].map((i) => i.name)], // Free of imports; and `forgetAll` goes by how the names begin.
  };
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.[jt]s$/.test(f) && f !== 'storage.ts')) {
    for (const [name] of readFileSync(new URL(file.replaceAll('\\', '/'), src), 'utf8').matchAll(/wafer-games\.[\w-]*/g)) {
      expect(ALLOWED[file] ?? [], `src/${file} writes out "${name}". Put it on the list in src/storage.ts, which says what happens to it, and use SAVED.….name here.`).toContain(name);
    }
  }
});

test('no two items have the same name, and no name in the browsers of players has changed', () => {
  expect(new Set(NAMES).size).toBe(NAMES.length);
  for (const name of ['progress-3', 'progress-2', 'night-told', 'achievements-2', 'best-score-2', 'best', 'best-streak', 'scores-2', 'cheat', 'backup', 'options', 'muted', 'sync-3', 'sync-2', 'sync-hint', 'fresh-start', 'board-2', 'board-own', 'player', 'no-stats', 'stats-key', 'progress', 'achievements', 'best-score', 'scores', 'sync', 'board']) {
    expect(NAMES, `wafer-games.${name} is gone from the list in src/storage.ts, so what players have saved under it is lost, and Reset progress leaves it behind`).toContain(`wafer-games.${name}`);
  }
});

test('each part of a save belongs to an item of the list', () => {
  const parts = Object.keys(clean({ nights: [[1, 1, 1]], path: [21] })).filter((part) => !['era', 'since'].includes(part)); // These two are about the save itself.
  expect([...new Set(LIST.flatMap(([, { sync }]) => sync))].sort(), 'In src/storage.ts, `sync` must name the parts of `Save` that carry the item, and every part must have an item').toEqual(parts.sort());
  for (const [key, { reset, erase }] of LIST) expect(erase || !reset, `${key}: Reset progress must not erase what Delete all my data keeps`).toBe(true);
});

test('Reset progress erases what the list says, and nothing else', async () => {
  const saved = full('wafer-games.unknown', 'other');
  stub({ localStorage: saved });
  const { wipe } = await import('../../src/progress');
  wipe();
  for (const [key, { name, reset }] of LIST) expect(name in saved, `${key} after Reset progress; see \`reset\` in src/storage.ts, and \`wipe\` in src/progress.ts`).toBe(!reset);
  expect(Object.keys(saved).sort()).toEqual(['other', 'wafer-games.board', 'wafer-games.board-2', 'wafer-games.fresh-start', 'wafer-games.muted', 'wafer-games.night-told', 'wafer-games.no-stats', 'wafer-games.options', 'wafer-games.player', 'wafer-games.stats-key', 'wafer-games.sync', 'wafer-games.sync-2', 'wafer-games.sync-3', 'wafer-games.sync-hint', 'wafer-games.unknown']);
});

test('Delete all my data erases every item of the game but those that the list keeps', async () => {
  const saved = full('wafer-games.unknown', 'other');
  stub({ localStorage: saved, document: { querySelector: () => null }, addEventListener: () => {} });
  const { forgetAll } = await import('../../src/diagnostics');
  forgetAll();
  for (const [key, { name, erase }] of LIST) expect(name in saved, `${key} after Delete all my data; see \`erase\` in src/storage.ts, and \`forgetAll\` in src/diagnostics.ts, which has its own names`).toBe(!erase);
  expect(Object.keys(saved).sort()).toEqual(['other', 'wafer-games.no-stats', 'wafer-games.stats-key']);
});

test('the progress and the link of the version before are taken over once, both or neither', () => {
  const saved = new Saved(), at = (name: string) => saved[`wafer-games.${name}`];
  stub({ localStorage: saved });
  bringOver();
  expect(Object.keys(saved)).toEqual([]);
  Object.assign(saved, { 'wafer-games.progress-2': 'p', 'wafer-games.sync-2': 's' });
  bringOver();
  expect([at('progress-3'), at('sync-3'), at('progress-2'), at('sync-2')]).toEqual(['p', 's', 'p', 's']);
  // An old tab goes on.
  Object.assign(saved, { 'wafer-games.progress-2': 'more', 'wafer-games.sync-2': 'more' });
  saved.removeItem('wafer-games.sync-3'); // The link was left.
  bringOver();
  expect([at('progress-3'), at('sync-3')]).toEqual(['p', undefined]);
});

test('a copy in memory follows what other tabs save, and what cannot be saved counts until they do', () => {
  const NAME = 'wafer-games.a-test', saved = new Saved();
  let full = false, copy: Record<string, any> = {};
  class Limited extends Saved { setItem(key: string, value: string) { if (full) throw new Error('full'); super.setItem(key, value); } }
  Object.setPrototypeOf(saved, Limited.prototype);
  stub({ localStorage: saved });
  const load = () => look(NAME, (s) => { copy = s; });
  expect(load()).toBe(true); // For the first time, although there is none.
  expect(copy).toEqual({});
  keep(NAME, { a: 1 });
  expect(load()).toBe(false); // Its own change.
  saved[NAME] = '{"a":2}';
  expect(load()).toBe(true);
  expect(copy).toEqual({ a: 2 });
  full = true;
  keep(NAME, { a: 3 });
  expect([saved[NAME], read(NAME), load()]).toEqual(['{"a":2}', '{"a":3}', false]);
  saved[NAME] = '{"a":4}'; // Another tab has had room for it.
  expect(load()).toBe(true);
  expect(copy).toEqual({ a: 4 });
  full = false;
  keep(NAME, { a: 5 });
  expect(saved[NAME]).toBe('{"a":5}');
  for (const damaged of ['{', 'null', '7']) {
    saved[NAME] = damaged;
    expect(load()).toBe(true);
    expect(Object.keys(copy)).toEqual([]);
  }
});
