import { expect, test } from '@playwright/test';
import { digest } from '../../src/cheats';

test('a cheat code may be typed with any capitals, spaces and punctuation', async () => {
  const hash = await digest('Not a code, 7');
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect(await digest(' NOTACODE7 ')).toBe(hash);
  expect(await digest('not a code 8')).not.toBe(hash);
});
