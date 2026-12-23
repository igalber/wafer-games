import { defineConfig, devices } from '@playwright/test';

const DEV = 'http://localhost:5174', BUILT = 'http://localhost:4174';
const ci = !!process.env.CI;

// The full suite, with the 3D drawn; `playwright.fast.config.ts` is the one for pull requests.
// Unit tests run in Node. Browser tests play the dev server, which exposes the game to scripts; `built` checks what is deployed.
export default defineConfig<{ graphics: boolean }>({
  testDir: 'tests',
  timeout: 120_000,
  expect: { timeout: 20_000 }, // Software rendering is slow.
  forbidOnly: ci,
  // The browsers draw WebGL on the CPU, so more of them at once only slow each other down.
  workers: 2,
  reporter: ci ? [['github'], ['list'], ['html', { open: 'never' }]] : [['list'], ['./tests/summary.ts']],
  use: { baseURL: DEV, screenshot: 'only-on-failure' },
  projects: [
    { name: 'unit', testDir: 'tests/unit' },
    { name: 'desktop', testDir: 'tests/browser', testIgnore: 'built.spec.ts', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } },
    { name: 'phone', testDir: 'tests/browser', testMatch: 'input.spec.ts', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: 'built', testDir: 'tests/browser', testMatch: 'built.spec.ts', use: { ...devices['Desktop Chrome'], baseURL: BUILT } },
  ],
  // Without --bypass-lock Vite refuses to start next to an open `npm run dev`, or right after the previous test run.
  webServer: [
    { command: 'npm run dev -- --port 5174 --strictPort --bypass-lock', url: DEV, reuseExistingServer: !ci },
    { command: 'npm run build && npm run preview -- --port 4174 --strictPort --bypass-lock', url: BUILT },
  ],
});
