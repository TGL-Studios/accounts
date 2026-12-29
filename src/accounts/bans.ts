import type { ProviderName } from '../../shared/answers';
import type { Env } from '../env';
import { keyedHash } from '../security/hashing';
import { now } from '../settings';

export type Ban = { until: number; reason: string | null };

const hashesOf = (env: Env, provider: ProviderName, outerId: string): string[] =>
  env.barKeys.map((key) => keyedHash(key, `${provider}:${outerId}`));

export const hashSignIn = ({ barKeys: [newest] }: Env, provider: ProviderName, outerId: string): string =>
  keyedHash(newest, `${provider}:${outerId}`);

export function barSignIn(env: Env, provider: ProviderName, outerId: string, { until, reason }: Ban): void {
  env.db.run(
    `INSERT INTO barred (hash, until, reason) VALUES (:hash, :until, :reason)
     ON CONFLICT (hash) DO UPDATE SET until = excluded.until, reason = excluded.reason`,
    { hash: hashSignIn(env, provider, outerId), until, reason },
  );
}

export const findBar = (env: Env, provider: ProviderName, outerId: string): Ban | undefined =>
  env.db.get<Ban>(
    `SELECT until, reason FROM barred
     WHERE hash IN (SELECT value FROM json_each(:hashes)) AND until > :now ORDER BY until DESC LIMIT 1`,
    { hashes: JSON.stringify(hashesOf(env, provider, outerId)), now: now() },
  );
