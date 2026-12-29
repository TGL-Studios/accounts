import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLIENTS } from './games/clients';
import type { Config } from './env';
import type { Backups } from './jobs/back-up';
import { MOST } from './settings';

function setting(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`The setting ${name} is missing.`);
  return value;
}

/** Secrets are files, because a process shows its settings to too many others. */
const secret = (name: string): string => readFileSync(join(setting('SECRETS'), name), 'utf8').trim();

export const databasePath = (): string => join(setting('DATA'), 'accounts.sqlite');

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
  cookieKey: secret('cookie-key'),
  barKey: secret('bar-key'),
  clientHashes: Object.fromEntries(CLIENTS.map(({ id }) => [id, secret(`client-${id}`)])),
  alertWebhook: secret('alert-webhook'),
  backupToken: secret('backup-token'),
  backupFolder: setting('BACKUPS'),
  newAccountsADay: MOST.newAccountsADay,
  feed: setting('FEED'),
  localGame: '',
});
