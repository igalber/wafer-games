import { expect, test } from '@playwright/test';
import { cardIn, problem, write, type Result } from '../proof';

const head = 'a'.repeat(40);
const row = (project: string, passed = 1, failed = 0) => ({ project, passed, failed, skipped: 0, flaky: 0 });
const good: Result = { status: 'passed', commit: head, dirty: false, card: 'NVIDIA GeForce RTX 3070 Ti', minutes: 1, at: '2026-01-01T00:00Z', rows: ['unit', 'desktop', 'phone', 'built'].map((p) => row(p)) };
const check = (change: Partial<Result>) => problem(`## Full test suite\n\n${write({ ...good, ...change })}`, head);

test.describe('result of the full suite in a pull request', () => {
  test('is accepted when it passed on the last commit', () => expect(check({})).toBe(''));
  test('is required', () => expect(problem('', head)).toContain('no result'));
  test('must be for the last commit, with nothing uncommitted', () => {
    expect(check({ commit: 'b'.repeat(40) })).toContain('the last one is');
    expect(check({ dirty: true })).toContain('uncommitted');
  });
  test('must be drawn on a graphics card', () => {
    expect(check({ card: '' })).toContain('without a graphics card');
    expect(problem(write(good).replace(' on NVIDIA GeForce RTX 3070 Ti', ''), head)).toContain('without a graphics card'); // As written before the card was named.
  });
  test('names the card, and does not take the CPU for one', () => {
    expect(cardIn('ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Ti (0x00002482) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('NVIDIA GeForce RTX 3070 Ti');
    expect(cardIn('ANGLE (AMD, AMD Radeon(TM) Graphics (0x0000164E) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('AMD Radeon(TM) Graphics');
    expect(cardIn('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')).toBe('');
    expect(cardIn('ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('');
    expect(cardIn('nothing: no WebGL')).toBe('');
  });
  test('must have passed, in every project', () => {
    expect(check({ status: 'failed' })).toContain('failed');
    expect(check({ rows: good.rows.slice(1) })).toContain('"unit"');
    expect(check({ rows: [...good.rows.slice(0, 3), row('built', 1, 1)] })).toContain('"built"');
  });
});
