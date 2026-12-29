import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

/** Safari keeps no secure cookies on http://localhost, so it gets a copy of its own over HTTPS. */
const PLAIN = 'http://localhost:8790';
const SECURE = 'https://localhost:8791';
const GAME = 'http://127.0.0.1:8792';
const TLS_FILES = '.local/tls';

mkdirSync(TLS_FILES, { recursive: true });
execFileSync(
  'openssl',
  // prettier-ignore
  ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2',
   '-subj', '/CN=localhost', '-keyout', `${TLS_FILES}/key.pem`, '-out', `${TLS_FILES}/cert.pem`],
  { stdio: 'ignore' },
);

const serve = (
  address: string,
  env: Record<string, string>,
): { command: string; url: string; env: Record<string, string>; ignoreHTTPSErrors: boolean } => ({
  command: 'node .local/stand-in.js',
  url: `${address}/account/health`,
  env: { PORT: new URL(address).port, LOCAL_GAME: GAME, ...env },
  ignoreHTTPSErrors: true,
});

export default defineConfig({
  testDir: 'test/browser',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: true,
  timeout: 30_000,
  workers: 4,
  use: { baseURL: PLAIN, trace: 'retain-on-failure' },
  projects: [
    { name: 'chrome', use: devices['Desktop Chrome'] },
    { name: 'phone', use: devices['Pixel 7'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    {
      name: 'safari',
      use: { ...devices['Desktop Safari'], baseURL: SECURE, ignoreHTTPSErrors: true },
    },
  ],
  webServer: [
    serve(PLAIN, {}),
    serve(SECURE, { TLS_FILES }),
    { command: 'node test/browser/game.ts', url: GAME, env: { PORT: new URL(GAME).port } },
  ],
});
