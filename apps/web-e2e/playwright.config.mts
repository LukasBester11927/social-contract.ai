import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

/**
 * Deliberately free of `@nx/*` imports: Playwright loads this file through its
 * own ESM loader, which cannot initialise Nx's native binding.
 *
 * Written as `.mts` so Node treats it as ESM regardless of the workspace type.
 */
const workspaceRoot = fileURLToPath(new URL('../..', import.meta.url));
const baseURL = process.env['BASE_URL'] ?? 'http://localhost:4200';
const apiURL = process.env['API_URL'] ?? 'http://localhost:3000';
const isCI = !!process.env['CI'];

/**
 * A client address of this run's own, inside the TEST-NET-2 documentation
 * range reserved by RFC 5737.
 *
 * The API rate limits registration to five per IP per hour, and `trust proxy`
 * makes it read this header. Without it every run shares one address with
 * every previous run and with whatever manual testing has happened on the
 * machine, so the suite starts failing on "Too many registration attempts" for
 * reasons that have nothing to do with the code under test.
 */
const clientAddress = `198.51.100.${1 + Math.floor(Math.random() * 250)}`;

export default defineConfig({
  testDir: './src',
  outputDir: '../../dist/.playwright/apps/web-e2e/test-output',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: isCI ? 1 : undefined,
  reporter: isCI
    ? [
        ['dot'],
        [
          'html',
          {
            outputFolder: '../../dist/.playwright/apps/web-e2e/report',
            open: 'never',
          },
        ],
      ]
    : [['list']],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    extraHTTPHeaders: { 'X-Forwarded-For': clientAddress },
  },
  // Both servers, not just the web one.
  //
  // The dev server proxies `/api` straight through, so every test that signs
  // in, registers or hits a guarded route needs the API up as well. With only
  // the web server here the suite passed or failed depending on whether
  // somebody happened to have `npm start` running, and a missing API showed up
  // as a form reporting a connection problem rather than as anything that
  // named the real cause.
  webServer: [
    {
      command: 'npx nx run api:serve',
      url: `${apiURL}/api/health`,
      reuseExistingServer: !isCI,
      timeout: 120_000,
      cwd: workspaceRoot,
    },
    {
      command: 'npx nx run web:serve:development',
      url: baseURL,
      reuseExistingServer: !isCI,
      timeout: 120_000,
      cwd: workspaceRoot,
    },
  ],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
