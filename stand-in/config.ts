import { sha256 } from '../src/security/hashing';
import type { Config } from '../src/env';

const secretHash = sha256('local-secret');

/** For work on one computer and for tests. Nothing in here is real. */
export const LOCAL_CONFIG: Config = {
  origin: 'http://localhost:8787',
  googleId: 'local-google',
  googleSecret: 'google-secret',
  discordId: 'local-discord',
  discordSecret: 'discord-secret',
  turnstile: undefined,
  cookieKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  barKey: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBA',
  clientHashes: { cities: secretHash, 'cities-beta': secretHash },
  alertWebhook: '',
  backupToken: '',
  backupFolder: '',
  newAccountsADay: 3000,
  feed: 'local-1',
  localGame: 'http://127.0.0.1:3000',
};
