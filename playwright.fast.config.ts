import { defineConfig } from '@playwright/test';
import full from './playwright.config';

// The suite for pull requests: the unit tests and the browser tests tagged `@critical`, with nothing drawn, as that is what takes the time.
export default defineConfig(full, {
  reporter: process.env.CI ? full.reporter : 'list',
  use: { graphics: false },
  projects: full.projects!.map((p) => (p.name === 'unit' ? p : { ...p, grep: /@critical/ })),
});
