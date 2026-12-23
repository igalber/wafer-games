import { defineConfig } from 'vite';

// Relative asset paths, so the build works on any host and under any path.
export default defineConfig({
  base: './',
  // stats.html is the owner's page with the play statistics.
  build: { rolldownOptions: { input: ['index.html', 'stats.html'] } },
});
