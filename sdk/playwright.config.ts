import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'test/browser',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: true,
  workers: 3,
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chrome', use: devices['Desktop Chrome'] },
    { name: 'phone', use: devices['Pixel 7'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'safari', use: devices['Desktop Safari'] },
  ],
});
