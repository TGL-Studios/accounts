import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readConfig } from '../src/config';
import { digest } from '../src/security/hashing';
import { newFolder } from './support/environment';

const key = (text: string): string => digest(text).toString('base64url');

let folder: string;
const write = (name: string, content: string): void => {
  writeFileSync(join(folder, name), content);
};

beforeEach(() => {
  folder = newFolder();
  for (const name of ['google-secret', 'discord-secret', 'turnstile-secret', 'backup-token'])
    write(name, `${name}\n`);
  for (const name of ['cookie-key', 'bar-key', 'client-cities', 'client-cities-beta']) write(name, key(name));
  vi.stubEnv('SECRETS', folder);
  for (const name of ['ORIGIN', 'GOOGLE_ID', 'DISCORD_ID', 'TURNSTILE_KEY', 'BACKUPS', 'FEED'])
    vi.stubEnv(name, name.toLowerCase());
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it('reads secrets, and keys with the new and the old value', () => {
  write('cookie-key', `${key('new')},${key('old')}\n`);
  expect(readConfig()).toMatchObject({
    googleSecret: 'google-secret',
    cookieKeys: [digest('new'), digest('old')],
    clientHashes: { cities: [digest('client-cities')] },
  });
});

it.each([
  ['backup-token', '\n', 'backup-token is empty'],
  ['bar-key', 'short', '32 bytes'],
  ['client-cities', `${key('new')},`, '32 bytes'],
])('does not start with a bad %s', (name, content, problem) => {
  write(name, content);
  expect(() => readConfig()).toThrow(problem);
});

it('does not start without a setting', () => {
  vi.stubEnv('FEED', '');
  expect(() => readConfig()).toThrow('FEED is missing');
});
