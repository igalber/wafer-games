import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Numbered as in TFS: the day and time (UTC) of the commit, which also works where only the last commits were fetched, and its id. */
function build() {
  try {
    return execFileSync('git', ['log', '-1', '--date=format-local:%Y%m%d.%H%M', '--format=%cd (%h)'], { encoding: 'utf8', env: { ...process.env, TZ: 'UTC' } }).trim();
  } catch {
    return 'unknown'; // Built from a copy without its history.
  }
}

/** Writes sw.js, the service worker, with the files of the game that it stores. Its version changes with any of them. */
const worker: Plugin = {
  name: 'worker',
  apply: 'build',
  enforce: 'post', // After the pages have been made.
  generateBundle(_, bundle) {
    const files = Object.values(bundle).filter((f) => !/(^|\/)(stats|privacy)[.-]/.test(f.fileName)).sort((a, b) => (a.fileName < b.fileName ? -1 : 1));
    const version = createHash('sha256');
    for (const f of files) version.update(f.fileName).update(f.type === 'chunk' ? f.code : f.source);
    const values = { files: files.map((f) => (f.fileName === 'index.html' ? './' : f.fileName)), version: version.digest('hex').slice(0, 12) };
    const source = readFileSync('src/worker.js', 'utf8')
      .replace(/(\/\* files \*\/) \[\]/, (_, mark) => `${mark} ${JSON.stringify(values.files)}`)
      .replace(/(\/\* version \*\/) ''/, (_, mark) => `${mark} ${JSON.stringify(values.version)}`);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  },
};

// Relative asset paths, so the build works on any host and under any path.
export default defineConfig({
  base: './',
  plugins: [worker],
  // The worktrees of other sessions are inside the main folder, and a page there would reload whenever their files change.
  // Not `**/.claude/...`, which would also match every file of a server that runs in a worktree.
  server: { watch: { ignored: [`${resolve('.claude/worktrees').replaceAll('\\', '/')}/**`] } },
  define: { __BUILD__: JSON.stringify(build()) },
  // stats.html is the owner's page with the play statistics.
  build: { rolldownOptions: { input: ['index.html', 'stats.html', 'privacy.html'] } },
});
