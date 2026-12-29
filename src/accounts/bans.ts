import type { ProviderName } from '../../shared/answers';
import type { Env } from '../env';
import { keyedHash, secretValues } from '../security/hashing';
import { now } from '../settings';

export type Ban = { until: number; reason: string | null };

/** One hash for each value of the key. */
const hashesOf = (env: Env, provider: ProviderName, outerId: string): string[] =>
  secretValues(env.barKey).map((key) => keyedHash(key, `${provider}:${outerId}`));

/** Stands for a sign-in where its ID must not be stored. */
export function hashSignIn(env: Env, provider: ProviderName, outerId: string): string {
  const [hash] = hashesOf(env, provider, outerId);
  if (hash === undefined) throw new Error('The key for bans is missing.');
  return hash;
}

/** Keeps a ban alive when the account goes, without keeping the provider's ID. */
export function barSignIn(env: Env, provider: ProviderName, outerId: string, { until, reason }: Ban): void {
  env.db.run(
    `INSERT INTO barred (hash, until, reason) VALUES (:hash, :until, :reason)
     ON CONFLICT (hash) DO UPDATE SET until = excluded.until, reason = excluded.reason`,
    { hash: hashSignIn(env, provider, outerId), until, reason },
  );
}

/** A ban that outlived its account. */
export const findBar = (env: Env, provider: ProviderName, outerId: string): Ban | undefined =>
  env.db.get<Ban>(
    `SELECT until, reason FROM barred
     WHERE hash IN (SELECT value FROM json_each(:hashes)) AND until > :now ORDER BY until DESC LIMIT 1`,
    { hashes: JSON.stringify(hashesOf(env, provider, outerId)), now: now() },
  );
