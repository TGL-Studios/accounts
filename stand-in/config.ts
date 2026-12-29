import { digest, parseKeys, type Keys } from '../src/security/hashing';
import type { Config } from '../src/env';

const secretHash: Keys = [digest('local-secret')];

export const LOCAL_CONFIG: Config = {
  origin: 'http://localhost:8787',
  googleId: 'local-google',
  googleSecret: 'google-secret',
  discordId: 'local-discord',
  discordSecret: 'discord-secret',
  turnstile: undefined,
  cookieKeys: parseKeys('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'),
  barKeys: parseKeys('BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBA'),
  clientHashes: { cities: secretHash, 'cities-beta': secretHash },
  backupToken: 'local-backup-token',
  backupFolder: '.local/backups',
  newAccountsADay: 3000,
  feed: 'local-1',
  localGame: 'http://127.0.0.1:3000',
};
