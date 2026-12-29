import type { Database } from './database';
import type { Limits } from './security/limits';

/** Keys and hashes can hold a new and an old value, separated by a comma, so they can be changed without a gap. */
export type Config = {
  /** Where players reach this service, without a slash at the end. */
  origin: string;
  googleId: string;
  googleSecret: string;
  discordId: string;
  discordSecret: string;
  /** Undefined only in the stand-in, which lets everybody through. */
  turnstile: { key: string; secret: string } | undefined;
  cookieKey: string;
  barKey: string;
  /** The SHA-256 hashes of the games' secrets, by client ID. */
  clientHashes: Readonly<Record<string, string>>;
  /** Where our alerts go. Nothing is posted if it is empty. */
  alertWebhook: string;
  /** What the machine that fetches our backups has to send. */
  backupToken: string;
  backupFolder: string;
  newAccountsADay: number;
  /** Names the list of changes. It needs a new name after the database was restored. */
  feed: string;
  /** Lets the games come back to a copy on this computer. Empty in the real service. */
  localGame: string;
};

export type Env = Config & { db: Database; limits: Limits };
