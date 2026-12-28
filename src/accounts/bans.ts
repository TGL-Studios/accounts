import type { ProviderName } from '../../shared/answers';
import { keyedHash, secretValues } from '../security/hashing';
import { now } from '../settings';

export type Ban = { until: number; reason: string | null };

/** One hash for each key in BAR_KEY. New rows use the first. */
const hashesOf = (env: Env, provider: ProviderName, outerId: string): Promise<string[]> =>
  Promise.all(secretValues(env.BAR_KEY).map((key) => keyedHash(key, `${provider}:${outerId}`)));

/** Keeps a ban alive when the account goes, without keeping the provider's ID. */
export async function barSignIn(
  env: Env,
  { provider, outerId }: { provider: ProviderName; outerId: string },
  { until, reason }: Ban,
): Promise<D1PreparedStatement> {
  const [hash] = await hashesOf(env, provider, outerId);
  return env.DB.prepare(
    `INSERT INTO barred (hash, until, reason) VALUES (?, ?, ?)
     ON CONFLICT (hash) DO UPDATE SET until = excluded.until, reason = excluded.reason`,
  ).bind(hash, until, reason);
}

/** A ban that outlived its account. */
export async function findBar(env: Env, provider: ProviderName, outerId: string): Promise<Ban | undefined> {
  const hashes = await hashesOf(env, provider, outerId);
  const ban = await env.DB.prepare(
    `SELECT until, reason FROM barred WHERE hash IN (${hashes.map(() => '?').join()}) AND until > ?
     ORDER BY until DESC LIMIT 1`,
  )
    .bind(...hashes, now())
    .first<Ban>();
  return ban ?? undefined;
}
