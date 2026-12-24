import { expect, test } from '@playwright/test';
import { acceptName, NAME_LENGTH, nameProblem, tidyName } from '../../src/names';

test('ordinary names are accepted, also those with a refused word inside', () => {
  for (const name of ['Dana', 'Igal 2', "O'Brien", 'Anne-Marie', 'J. R. Smith', 'wafer_king', 'WWWWWWWWWWWWWWWW', 'Cassandra', 'Yoshito', 'Matsushita', 'Hancock', 'Dickson', 'Slutsky', 'Scunthorpe', 'Cummings', 'Titan',
    'Hassan', 'Grape', 'Therapist', 'Niger', 'Nigel', 'Lisa S. Smith', 'Essex', 'Peacock', 'Assaf', 'Shitrit', 'Nazir', 'Arsenal', 'Homer', 'Wankel', 'Bass Player', 'Tycoon', 'McDonald', 'Class 55']) {
    expect(nameProblem(name), name).toBe('');
    expect(acceptName(name)).toBe(name);
  }
  expect(nameProblem('')).toBe(''); // A name is optional.
});

test('only English letters, with digits and a few signs', () => {
  for (const name of ['דנה', 'Dana דנה', 'José', 'Дима', '李', 'Dana😀', '<b>Dana', 'Dana\u202e', 'a/b', '12345', '...']) expect(nameProblem(name), name).toContain('English letters');
  expect(nameProblem('a'.repeat(NAME_LENGTH + 1))).toContain(`${NAME_LENGTH}`);
});

test('slurs and curses are refused, also in disguise', () => {
  for (const name of ['fuck', 'FUCK you', 'Shit', 'sh1t', 'shiiiit', 's.h.i.t', 's h i t', 'Mr Shit', 'BigDick', 'fuuuck3r', 'xXfuckXx', 'f-u-c-k', 'bitches', 'a55', 'Dumb Ass', '5lut', 'N1gger', 'nigga', 'Faggot', 'Shit123', 'nazi', 'Hitler', 'cunts', 'assh0le']) {
    expect(nameProblem(name), name).toContain('inspection');
    expect(acceptName(name), name).toBe('');
  }
});

test('spaces are put in order, and the apostrophe of a phone is accepted', () => {
  expect(tidyName('  Dana \n  Levi ')).toBe('Dana Levi');
  expect(acceptName('O’Brien')).toBe("O'Brien");
  for (const odd of [undefined, null, 7, {}, ['Dana']]) expect(acceptName(odd)).toBe('');
});
