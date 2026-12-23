import { expect, test } from '@playwright/test';
import { problem, write, type Result } from '../proof';

const head = 'a'.repeat(40);
const row = (project: string, passed = 1, failed = 0) => ({ project, passed, failed, skipped: 0, flaky: 0 });
const good: Result = { status: 'passed', commit: head, dirty: false, minutes: 1, at: '2026-01-01T00:00Z', rows: ['unit', 'desktop', 'phone', 'built'].map((p) => row(p)) };
const check = (change: Partial<Result>) => problem(`## Full test suite\n\n${write({ ...good, ...change })}`, head);

test.describe('result of the full suite in a pull request', () => {
  test('is accepted when it passed on the last commit', () => expect(check({})).toBe(''));
  test('is required', () => expect(problem('', head)).toContain('no result'));
  test('must be for the last commit, with nothing uncommitted', () => {
    expect(check({ commit: 'b'.repeat(40) })).toContain('the last one is');
    expect(check({ dirty: true })).toContain('uncommitted');
  });
  test('must have passed, in every project', () => {
    expect(check({ status: 'failed' })).toContain('failed');
    expect(check({ rows: good.rows.slice(1) })).toContain('"unit"');
    expect(check({ rows: [...good.rows.slice(0, 3), row('built', 1, 1)] })).toContain('"built"');
  });
});
