import type { Database } from './database';
import type { ClientId } from './games/clients';
import type { Keys } from './security/hashing';
import type { Limits } from './security/limits';

export type Config = {
  origin: string;
  googleId: string;
  googleSecret: string;
  discordId: string;
  discordSecret: string;
  turnstile: { key: string; secret: string } | undefined;
  cookieKeys: Keys;
  barKeys: Keys;
  clientHashes: Readonly<Record<ClientId, Keys>>;
  backupToken: string;
  backupFolder: string;
  newAccountsADay: number;
  feed: string;
  localGame: string | undefined;
};

export type Env = Config & { db: Database; limits: Limits };
