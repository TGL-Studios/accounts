import { defineConfig, devices } from '@playwright/test';

const SERVICE = 'http://localhost:8790';
const GAME = 'http://127.0.0.1:8792';

export default defineConfig({
  testDir: 'test/browser',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: true,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { baseURL: SERVICE, trace: 'retain-on-failure' },
  projects: [
    { name: 'chrome', use: devices['Desktop Chrome'] },
    { name: 'phone', use: devices['Pixel 7'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
  ],
  webServer: [
    {
      command: 'node .local/stand-in.js',
      url: `${SERVICE}/account/health`,
      env: { PORT: new URL(SERVICE).port, LOCAL_GAME: GAME },
    },
    { command: 'node test/browser/game.ts', url: GAME, env: { PORT: new URL(GAME).port } },
  ],
});
