import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { FullResult, Reporter, Suite } from '@playwright/test/reporter';

const FILE = 'test-results/full-suite.md';
const git = (args: string) => execSync(`git ${args}`, { encoding: 'utf8' }).trim();

/** Writes the result of the full suite as a block to paste into the pull request. */
export default class Summary implements Reporter {
  private suite!: Suite;
  private commit = '';

  onBegin(_config: unknown, suite: Suite) {
    this.suite = suite;
    // What is tested is what is there at the start.
    try { this.commit = git('rev-parse --short HEAD') + (git('status --porcelain') ? ' plus uncommitted changes' : ''); } catch { this.commit = 'unknown'; }
  }

  onEnd(result: FullResult) {
    const rows = this.suite.suites.map((project) => {
      const tests = project.allTests();
      const count = (outcome: string) => tests.filter((t) => t.outcome() === outcome).length;
      return `| ${project.title} | ${count('expected')} | ${count('unexpected')} | ${count('skipped')} | ${count('flaky')} |`;
    });
    const text = [
      `**${result.status}** on commit ${this.commit}, 3D drawn, ${(result.duration / 60_000).toFixed(1)} min, ${result.startTime.toISOString().slice(0, 16)}Z`,
      '', '| Project | Passed | Failed | Skipped | Flaky |', '|---|---|---|---|---|', ...rows, '',
    ].join('\n');
    mkdirSync('test-results', { recursive: true });
    writeFileSync(FILE, text);
    console.log(`\n${text}\nFor the pull request; also in ${FILE}`);
  }
}
