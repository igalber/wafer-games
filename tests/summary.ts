import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { FullResult, Reporter, Suite } from '@playwright/test/reporter';
import { write } from './proof';

const FILE = 'test-results/full-suite.md';
const git = (args: string) => execSync(`git ${args}`, { encoding: 'utf8' }).trim();
/** Any argument but these may leave tests out, and then it is not the full suite. */
const whole = process.argv.slice(2).every((a) => ['test', '--trace', '--trace=off', 'off'].includes(a));

/** Writes the result of the full suite as a block to paste into the pull request. */
export default class Summary implements Reporter {
  private suite!: Suite;
  private commit = 'unknown';
  private dirty = false;

  onBegin(_config: unknown, suite: Suite) {
    this.suite = suite;
    // What is tested is what is there at the start.
    try { this.commit = git('rev-parse HEAD'); this.dirty = !!git('status --porcelain'); } catch { /* not a repository */ }
  }

  onEnd(result: FullResult) {
    if (!whole) return;
    const text = write({
      status: result.status, commit: this.commit, dirty: this.dirty,
      minutes: result.duration / 60_000, at: `${result.startTime.toISOString().slice(0, 16)}Z`,
      card: this.suite.allTests().flatMap((t) => t.results.flatMap((r) => r.annotations)).find((a) => a.type === 'card')?.description ?? '',
      rows: this.suite.suites.filter((project) => project.title !== 'card').map((project) => {
        const tests = project.allTests();
        const count = (outcome: string) => tests.filter((t) => t.outcome() === outcome).length;
        return { project: project.title, passed: count('expected'), failed: count('unexpected'), skipped: count('skipped'), flaky: count('flaky') };
      }),
    });
    mkdirSync('test-results', { recursive: true });
    writeFileSync(FILE, text);
    console.log(`\n${text}\nFor the pull request; also in ${FILE}`);
  }
}
