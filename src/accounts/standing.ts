import { findGameVisit, issueCode } from '../games/visits';
import type { Visit } from '../http/visit';
import type { ProviderName } from '../../shared/answers';
import { now } from '../settings';
import type { Ban } from './bans';
import { startSession } from './sessions';

export type Standing = {
  id: string;
  delete_at: number | null;
  ban_until: number | null;
  ban_reason: string | null;
};

export async function findByLogin(
  db: D1Database,
  provider: ProviderName,
  outerId: string,
): Promise<Standing | undefined> {
  const found = await db
    .prepare(
      `SELECT a.id, a.delete_at, a.ban_until, a.ban_reason
       FROM logins l JOIN accounts a ON a.id = l.account_id WHERE l.provider = ? AND l.outer_id = ?`,
    )
    .bind(provider, outerId)
    .first<Standing>();
  return found ?? undefined;
}

export const banOf = ({ ban_until: until, ban_reason: reason }: Standing): Ban | undefined =>
  until !== null && until > now() ? { until, reason } : undefined;

export async function showBan(visit: Visit, ban: Ban): Promise<string> {
  await visit.seal('proof', { step: 'banned', ...ban });
  return '/problem?why=banned';
}

/** Returns where the browser goes next. */
export async function admit(visit: Visit, account: Standing): Promise<string> {
  const ban = banOf(account);
  if (ban !== undefined) return showBan(visit, ban);
  if (account.delete_at !== null) {
    await visit.seal('proof', { step: 'keep', account: account.id });
    return '/keep';
  }
  return enter(visit, account.id);
}

export async function enter(visit: Visit, account: string): Promise<string> {
  const session = await startSession(visit, account);
  const game = await findGameVisit(visit);
  if (game === undefined) {
    await visit.env.DB.batch(session);
    return '/';
  }
  const { address, statement } = await issueCode(visit, game, account);
  await visit.env.DB.batch([...session, statement]);
  return address;
}
