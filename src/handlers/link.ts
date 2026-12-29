import type { ProviderName } from '../../shared/answers';
import type { Ban } from '../accounts/bans';
import { countAddition } from '../accounts/entries';
import type { Session } from '../accounts/sessions';
import type { Standing } from '../accounts/standing';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { MOST, now } from '../settings';

/** A sign-in that a provider has just confirmed. */
export type Identity = {
  provider: ProviderName;
  outerId: string;
  /** The account this sign-in belongs to. */
  owner: Standing | undefined;
  ban: Ban | undefined;
};

/** Returns where the browser goes next. */
export function link(visit: Visit, session: Session, { provider, outerId, owner, ban }: Identity): string {
  const { account, hash } = session;
  const { db } = visit.env;
  if (owner?.id === account) return '/';
  if (ban !== undefined || (owner?.deleteAt ?? null) !== null) throw new Refusal('taken');
  if (owner !== undefined) {
    visit.seal('proof', { step: 'merge', provider, outerId, other: owner.id, session: hash });
    return '/merge';
  }
  countAddition(db, account);
  const added = db.run(
    `INSERT INTO logins (provider, outer_id, account_id, made)
     SELECT :provider, :outerId, :account, :now
     WHERE (SELECT COUNT(*) FROM logins WHERE account_id = :account) < :most`,
    { provider, outerId, account, now: now(), most: MOST.loginsPerAccount },
  );
  if (added === 0) throw new Refusal('too-many');
  return '/';
}
