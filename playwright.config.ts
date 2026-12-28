import { defineConfig, devices } from '@playwright/test';

/** Safari keeps no secure cookies on http://localhost, so it gets a copy of its own over HTTPS. */
const PLAIN = { protocol: 'http', port: 8790 };
const SECURE = { protocol: 'https', port: 8791 };

const addressOf = ({ protocol, port }: typeof PLAIN): string => `${protocol}://localhost:${String(port)}`;

const serve = (copy: typeof PLAIN): { command: string; url: string; ignoreHTTPSErrors: boolean } => {
  const place = `--persist-to .wrangler/browser-tests-${copy.protocol}`;
  const options = `--port ${String(copy.port)} --local-protocol ${copy.protocol} --var ORIGIN:${addressOf(copy)}`;
  return {
    command: `wrangler d1 migrations apply DB --local ${place} && wrangler dev ${place} ${options}`,
    url: `${addressOf(copy)}/account/health`,
    ignoreHTTPSErrors: true,
  };
};

export default defineConfig({
  testDir: 'test/browser',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: true,
  timeout: 30_000,
  workers: 4,
  use: { baseURL: addressOf(PLAIN), trace: 'retain-on-failure' },
  projects: [
    { name: 'chrome', use: devices['Desktop Chrome'] },
    { name: 'phone', use: devices['Pixel 7'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    {
      name: 'safari',
      use: { ...devices['Desktop Safari'], baseURL: addressOf(SECURE), ignoreHTTPSErrors: true },
    },
  ],
  webServer: [
    serve(PLAIN),
    serve(SECURE),
    { command: 'node test/browser/game.ts', url: 'http://127.0.0.1:3000' },
  ],
});
