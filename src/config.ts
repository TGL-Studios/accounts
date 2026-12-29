import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Config } from './env';
import type { Backups } from './jobs/back-up';
import { parseKeys, type Keys } from './security/hashing';
import { MOST } from './settings';

function setting(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`The setting ${name} is missing.`);
  return value;
}

function secret(name: string): string {
  const value = readFileSync(join(setting('SECRETS'), name), 'utf8').trim();
  if (value === '') throw new Error(`The secret ${name} is empty.`);
  return value;
}

const keys = (name: string): Keys => parseKeys(secret(name));

export const readPort = (): number => Number(setting('PORT'));

export const databasePath = (): string => join(setting('DATA'), 'accounts.sqlite');

export const readAlertWebhook = (): string => secret('alert-webhook');

export const readBackups = (): Backups => ({
  data: setting('DATA'),
  folder: setting('BACKUPS'),
  recipient: setting('BACKUP_RECIPIENT'),
  checker: 'dist/check-copy.js',
});

export const readConfig = (): Config => ({
  origin: setting('ORIGIN'),
  googleId: setting('GOOGLE_ID'),
  googleSecret: secret('google-secret'),
  discordId: setting('DISCORD_ID'),
  discordSecret: secret('discord-secret'),
  turnstile: { key: setting('TURNSTILE_KEY'), secret: secret('turnstile-secret') },
  cookieKeys: keys('cookie-key'),
  barKeys: keys('bar-key'),
  clientHashes: { cities: keys('client-cities'), 'cities-beta': keys('client-cities-beta') },
  backupToken: secret('backup-token'),
  backupFolder: setting('BACKUPS'),
  newAccountsADay: MOST.newAccountsADay,
  feed: setting('FEED'),
  localGame: undefined,
});
