import type { ProviderName } from '../../shared/answers';
import type { Env } from '../env';
import { issueCode } from '../games/codes';
import { findGameVisit } from '../games/visits';
import type { Visit } from '../http/visit';
import { now } from '../settings';
import { findBar, type Ban } from './bans';
import { countEntry } from './entries';
import { startSession } from './sessions';

export type Standing = {
  id: string;
  deleteAt: number | null;
  banUntil: number | null;
  banReason: string | null;
};
export const STANDING = 'a.id, a.delete_at AS deleteAt, a.ban_until AS banUntil, a.ban_reason AS banReason';

export const banOf = ({ banUntil: until, banReason: reason }: Standing): Ban | undefined =>
  until !== null && until > now() ? { until, reason } : undefined;

/** The account a sign-in belongs to, and the ban that applies to it, also if the account is gone. */
export function findOwner(
  env: Env,
  provider: ProviderName,
  outerId: string,
): { owner: Standing | undefined; ban: Ban | undefined } {
  const owner = env.db.get<Standing>(
    `SELECT ${STANDING} FROM logins l JOIN accounts a ON a.id = l.account_id
     WHERE l.provider = :provider AND l.outer_id = :outerId`,
    { provider, outerId },
  );
  return { owner, ban: owner === undefined ? findBar(env, provider, outerId) : banOf(owner) };
}

export function showBan(visit: Visit, ban: Ban): string {
  visit.seal('proof', { step: 'banned', ...ban });
  return '/problem?why=banned';
}

/** Returns where the browser goes next. The caller has already turned away a banned account. */
export function admit(visit: Visit, { id, deleteAt }: Standing): string {
  if (deleteAt === null) return enter(visit, id);
  visit.seal('proof', { step: 'keep', account: id });
  return '/keep';
}

export function enter(visit: Visit, account: string): string {
  renewSession(visit, account);
  const game = findGameVisit(visit);
  return game === undefined ? '/' : issueCode(visit, game, account);
}

export function renewSession(visit: Visit, account: string): void {
  countEntry(visit.env.db, account);
  startSession(visit, account);
}
