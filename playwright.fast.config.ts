import { defineConfig } from '@playwright/test';
import full from './playwright.config';

// The suite for pull requests: the unit tests and the browser tests tagged `@critical`, with nothing drawn, as GitHub's machines have no graphics card.
// Not `defineConfig(full, ...)`, which would bring the project `card` back.
export default defineConfig({
  ...full,
  reporter: process.env.CI ? full.reporter : 'list',
  workers: 2, // Shaders are still compiled, on the CPU.
  use: { ...full.use, graphics: false, launchOptions: {} },
  projects: full.projects!.filter((p) => p.name !== 'card').map((p) => (p.name === 'unit' ? p : { ...p, dependencies: [], grep: /@critical/ })),
});
