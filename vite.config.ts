import { execFileSync } from 'node:child_process';
import { defineConfig } from 'vite';

/** Numbered as in TFS: the day and time (UTC) of the commit, which also works where only the last commits were fetched, and its id. */
function build() {
  try {
    return execFileSync('git', ['log', '-1', '--date=format-local:%Y%m%d.%H%M', '--format=%cd (%h)'], { encoding: 'utf8', env: { ...process.env, TZ: 'UTC' } }).trim();
  } catch {
    return 'unknown'; // Built from a copy without its history.
  }
}

// Relative asset paths, so the build works on any host and under any path.
export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(build()) },
  // stats.html is the owner's page with the play statistics.
  build: { rolldownOptions: { input: ['index.html', 'stats.html', 'privacy.html'] } },
});
