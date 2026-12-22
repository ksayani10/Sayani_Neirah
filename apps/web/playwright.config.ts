import { defineConfig } from '@playwright/test';

/**
 * UI tests run against the DEV stack (API :4000 with DEMO_MODE=true, web :3000).
 * Each test resets the database to the seed via POST /admin/reset.
 * Servers are started automatically if not already running.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  // Next dev compiles each route on first visit, which can take several seconds.
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'npm run start:dev',
      cwd: '../api',
      url: 'http://localhost:4000/auth/me',
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: 'npm run dev',
      url: 'http://localhost:3000/login',
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
