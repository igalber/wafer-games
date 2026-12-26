import { expect, test } from '@playwright/test';
import { abilitiesOf, change, daysOf, loadOf, LOADS, loadsOf, wavesOf, weekOf } from '../../src/insights';

/* What the statistics page works out by itself. */

const DAY = 86_400_000;

test('waves without an end are filled in, and forged ones are left out', () => {
  expect(wavesOf([{ wave: 2, runs: 6, seconds: 50 }, { wave: 4, runs: 4, seconds: 90 }, { wave: 1e9, runs: 3 }, { wave: 2.5, runs: 1 }, { wave: null, runs: 2 }])).toEqual([
    { wave: 1, boss: false, ended: 0, reached: 10, seconds: null }, { wave: 2, boss: false, ended: 6, reached: 10, seconds: 50 },
    { wave: 3, boss: false, ended: 0, reached: 4, seconds: null }, { wave: 4, boss: false, ended: 4, reached: 4, seconds: 90 },
  ]);
  expect(wavesOf([])).toEqual([]);
  expect(wavesOf([{ wave: 10, runs: 1 }])[9].boss).toBe(true);
});

test('the typical loading time is found within its group', () => {
  const counts = (some: Record<number, number>) => LOADS.map((from) => some[from] ?? 0);
  expect(loadOf(counts({}), 0.5)).toBeNull();
  expect(loadOf(counts({ 1: 10 }), 0.5)).toBeCloseTo(1.25);
  expect(loadOf(counts({ 0: 5, 2: 5 }), 0.5)).toBeCloseTo(1);
  expect(loadOf(counts({ 0: 8, 30: 2 }), 0.9)).toBeCloseTo(45);
  expect(loadOf(counts({ 30: 3 }), 1)).toBeCloseTo(60);
  for (let n = 1; n < 40; n++) expect(loadOf(counts({ 0: n, 3: n * 2, 7: 1 }), 0.9)).toBeGreaterThan(3);
  expect(loadsOf([{ mouse0: 1, touch0: 2 }, { mouse0: 4, touch11: 1 }], 'mouse', 'touch')).toEqual(counts({ 0: 7, 30: 1 }));
  expect(loadsOf([{ mouse0: 1, touch0: 2 }], 'touch')[0]).toBe(2);
});

test('every day of the period is there, but none from before the statistics', () => {
  const now = Date.parse('2026-12-23T12:00Z'), names = (period: number, began: number | null) => daysOf([{ day: '2026-12-22', players: 3 }], period, began, now).map((d) => d.day);
  expect(names(3, 0)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
  expect(names(30, now - DAY)).toEqual(['2026-12-22', '2026-12-23']);
  expect(names(0, now - 2 * DAY)).toHaveLength(3);
  expect(names(7, null)).toEqual(['2026-12-23']);
});

test('the hours of the week move to the local time, over the end of the week too', () => {
  const rows = [{ hour: 167, visits: 4 }, { hour: 0, visits: 1 }];
  expect(weekOf(rows, 0)[6][23]).toBe(4);
  expect(weekOf(rows, 2)[0][1]).toBe(4);
  expect(weekOf(rows, -3)[6][21]).toBe(1);
});

test('a change is only told when the whole period before was counted', () => {
  const now = 100 * DAY + DAY / 2;
  expect(change(30, 20, { began: 0, now }, 7)).toBe('+50%');
  expect(change(10, 20, { began: 0, now }, 7)).toBe('−50%');
  expect(change(30, 20, { began: 90 * DAY, now }, 7)).toBe('');
  expect(change(30, 20, { began: 0, now }, 0)).toBe('');
  expect(change(30, 0, { began: 0, now }, 7)).toBe('');
});

test('nobody uses what they do not own', () => {
  const s = { weapons: [{ laser: 9, laser_players: 3, emo: null, emo_players: 0 }], upgrades: [{ id: 'laser1', players: 2 }, { id: 'emo1', players: 4 }] };
  expect(abilitiesOf(s, [{ id: 'laser', name: 'Laser' }, { id: 'emo', name: 'EMO' }])).toEqual([{ id: 'laser', name: 'Laser', uses: 9, users: 3, owners: 3 }, { id: 'emo', name: 'EMO', uses: 0, users: 0, owners: 4 }]);
});
