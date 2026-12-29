import type { ProviderName } from '../../shared/answers';
import type { Env } from '../env';
import { Refusal } from '../http/refusal';
import { random } from '../security/hashing';
import { MOST, now } from '../settings';
import { hashSignIn } from './bans';
import { countToday } from './entries';
import { takeName } from './renaming';
import { findOwner } from './standing';

/** Returns its ID. The caller runs it in a transaction. */
export function makeAccount(
  env: Env,
  { provider, outerId }: { provider: ProviderName; outerId: string },
  username: string,
): string {
  const { db } = env;
  const { owner, ban } = findOwner(env, provider, outerId);
  // Another tab was faster with the same sign-in, or it was banned in the meantime.
  if (owner !== undefined || ban !== undefined) throw new Refusal('old');
  const account = random(16);
  takeName(db, account, username);
  const signIn = hashSignIn(env, provider, outerId);
  if (!countToday(db, `made:${signIn}`, MOST.newAccountsPerSignInADay)) throw new Refusal('too-many', 429);
  if (!countToday(db, 'new', env.newAccountsADay)) throw new Refusal('full', 503);
  db.run('INSERT INTO accounts (id, username, made) VALUES (:account, :username, :now)', {
    account,
    username,
    now: now(),
  });
  db.run(
    `INSERT INTO logins (provider, outer_id, account_id, made)
     VALUES (:provider, :outerId, :account, :now)`,
    { provider, outerId, account, now: now() },
  );
  return account;
}
