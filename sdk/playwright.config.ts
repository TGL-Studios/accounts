import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'test/browser',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: true,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chrome', use: devices['Desktop Chrome'] },
    { name: 'phone', use: devices['Pixel 7'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
  ],
});
