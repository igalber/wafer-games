import { defineConfig, devices } from '@playwright/test';

const DEV = 'http://localhost:5174', BUILT = 'http://localhost:4174';
const ci = !!process.env.CI;
const browser = { testDir: 'tests/browser', dependencies: ['card'] };

// The full suite, with the 3D drawn on the graphics card; `playwright.fast.config.ts` is the one for pull requests, without either.
// Unit tests run in Node. Browser tests play the dev server, which exposes the game to scripts; `built` checks what is deployed.
export default defineConfig<{ graphics: boolean }>({
  testDir: 'tests',
  timeout: 120_000,
  expect: { timeout: 20_000 }, // On GitHub shaders are compiled on the CPU, which is slow.
  forbidOnly: ci,
  // Measured with 8 cores and an RTX 3070 Ti: 1 minute, against 13 with two workers and the 3D drawn on the CPU.
  workers: 6,
  fullyParallel: true, // Otherwise the longest file holds up the end.
  reporter: ci ? [['github'], ['list'], ['html', { open: 'never' }]] : [['list'], ['./tests/summary.ts']],
  // Without these arguments a browser without a window draws on the CPU. `card.setup.ts` checks that they worked.
  use: { baseURL: DEV, screenshot: 'only-on-failure', launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] } },
  projects: [
    { name: 'unit', testDir: 'tests/unit' },
    { name: 'card', testMatch: 'card.setup.ts' },
    { ...browser, name: 'desktop', testIgnore: 'built.spec.ts', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } },
    { ...browser, name: 'phone', testMatch: /(input|dismiss)\.spec\.ts/, use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { ...browser, name: 'built', testMatch: 'built.spec.ts', use: { ...devices['Desktop Chrome'], baseURL: BUILT } },
  ],
  // Always new servers: one that is there already may serve the files of another worktree. `tests/run.ts` keeps two runs apart.
  // Without --bypass-lock Vite refuses to start next to an open `npm run dev`, or right after the previous test run.
  webServer: [
    { command: 'npm run dev -- --port 5174 --strictPort --bypass-lock', url: DEV },
    { command: 'npm run build && npm run preview -- --port 4174 --strictPort --bypass-lock', url: BUILT },
  ],
});
