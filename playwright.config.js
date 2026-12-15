import { defineConfig, devices } from '@playwright/test';

// Browser smoke test: every page renders and responds to clicks in a real
// Chromium. The bridge is not started, so pages run on the simulated feed.
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  // Each test has its own browser context, so tests share nothing but the dev server.
  fullyParallel: true,
  workers: 4, // the CI runner's cores
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://127.0.0.1:5199', screenshot: 'only-on-failure' },
  // PW_CHANNEL=chrome uses an installed Google Chrome instead of Playwright's own build.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], channel: process.env.PW_CHANNEL || undefined } },
    // Safari's engine, run by the daily macOS workflow (PW_WEBKIT=1): the closest
    // automated check of scrolling and layout on a Mac.
    ...(process.env.PW_WEBKIT ? [{ name: 'webkit', use: { ...devices['Desktop Safari'] } }] : []),
  ],
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 5199 --strictPort',
    url: 'http://127.0.0.1:5199',
    reuseExistingServer: !process.env.CI,
  },
});
