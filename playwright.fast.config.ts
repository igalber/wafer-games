import { defineConfig } from '@playwright/test';
import full from './playwright.config';

// The suite for pull requests: the same tests, but nothing is drawn, which is what takes the time.
export default defineConfig(full, {
  reporter: process.env.CI ? full.reporter : 'list',
  use: { graphics: false },
});
