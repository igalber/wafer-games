import { readFileSync } from 'node:fs';

/* The result of the full suite in a pull request: `summary.ts` writes it and `.github/workflows/proof.yml` checks it. */

export interface Row { project: string; passed: number; failed: number; skipped: number; flaky: number }
export interface Result { status: string; commit: string; dirty: boolean; /** The graphics card, or empty. */ card: string; minutes: number; at: string; rows: Row[] }

const PROJECTS = ['unit', 'desktop', 'phone', 'built'];

/** The name of the graphics card in what WebGL says it draws with, such as "ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Ti (0x00002482) Direct3D11 vs_5_0 ps_5_0, D3D11)"; empty when that is the CPU. */
export function cardIn(renderer: string): string {
  if (/swiftshader|llvmpipe|basic render|software/i.test(renderer)) return '';
  return /^ANGLE \([^,]+, (.+?)(?: \(0x| Direct3D)/.exec(renderer)?.[1] ?? '';
}

export const write = (r: Result) => [
  `**${r.status}** on commit ${r.commit}${r.dirty ? ' plus uncommitted changes' : ''}, 3D ${r.card ? `drawn on ${r.card}` : 'not drawn on a graphics card'}, ${r.minutes.toFixed(1)} min, ${r.at}`,
  '', '| Project | Passed | Failed | Skipped | Flaky |', '|---|---|---|---|---|',
  ...r.rows.map((t) => `| ${t.project} | ${t.passed} | ${t.failed} | ${t.skipped} | ${t.flaky} |`), '',
].join('\n');

/** What is wrong with the result in this description of a pull request whose last commit is `head`; empty when it is fine. */
export function problem(body: string, head: string): string {
  const found = /\*\*(\w+)\*\* on commit ([0-9a-f]{40})( plus uncommitted changes)?, 3D (drawn on \w)?/.exec(body);
  if (!found) return 'The description has no result of the full suite.';
  const [, status, commit, dirty, card] = found;
  if (commit !== head) return `The result is for commit ${commit}, but the last one is ${head}.`;
  if (dirty) return 'The full suite was run with uncommitted changes.';
  if (status !== 'passed') return `The full suite ended as "${status}".`;
  if (!card) return 'The full suite was run without a graphics card.';
  for (const project of PROJECTS) {
    const row = new RegExp(`^\\| ${project} \\| (\\d+) \\| (\\d+) \\|`, 'm').exec(body);
    if (!row || row[1] === '0') return `No test of "${project}" was run.`;
    if (row[2] !== '0') return `Tests of "${project}" failed.`;
  }
  return '';
}

// Run by GitHub, which describes the pull request in a file.
if (process.argv[1]?.endsWith('proof.ts')) {
  const { pull_request: pr } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, 'utf8'));
  const wrong = problem((pr.body ?? '').replaceAll('\r', ''), pr.head.sha);
  if (wrong) {
    console.log(`::error::${wrong} Run "npm test" on the last commit and paste the result it prints into the description.`);
    process.exitCode = 1;
  } else console.log('The full suite passed on the last commit.');
}
