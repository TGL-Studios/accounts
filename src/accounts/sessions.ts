import { IS_ACTIVE } from '../database';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { random, sha256 } from '../security/hashing';
import { DAY, LASTS, now } from '../settings';
import { tellGames } from './changes';
import { deviceOf } from './device';

export type Session = { hash: string; account: string; username: string; namedAt: number; isFresh: boolean };

type SessionRow = { account_id: string; username: string; named_at: number; fresh_at: number; seen: number };

/** Moves the end of the session at most once a day, so that visits cost no writes. */
export async function findSession(visit: Visit): Promise<Session | undefined> {
  const token = visit.cookies.get('session');
  if (token === undefined) return undefined;
  const hash = await sha256(token);
  const time = now();
  const row = await visit.env.DB.prepare(
    `SELECT s.account_id, s.fresh_at, s.seen, a.username, a.named_at
     FROM sessions s JOIN accounts a ON a.id = s.account_id
     WHERE s.hash = ?1 AND s.expires > ?2 AND ${IS_ACTIVE}`,
  )
    .bind(hash, time)
    .first<SessionRow>();
  if (row === null) {
    visit.cookies.drop('session', 'in');
    return undefined;
  }
  if (row.seen < time - DAY) {
    await visit.env.DB.prepare('UPDATE sessions SET seen = ?, expires = ? WHERE hash = ?')
      .bind(time, time + LASTS.session, hash)
      .run();
    writeCookies(visit, token);
  }
  return {
    hash,
    account: row.account_id,
    username: row.username,
    namedAt: row.named_at,
    isFresh: row.fresh_at > time - LASTS.freshSignIn,
  };
}

export async function requireSession(visit: Visit): Promise<Session> {
  const session = await findSession(visit);
  if (session === undefined) throw new Refusal('signed-out', 401);
  return session;
}

export async function requireFreshSession(visit: Visit): Promise<Session> {
  const session = await requireSession(visit);
  if (!session.isFresh) throw new Refusal('not-fresh', 403);
  return session;
}

/** The caller runs the statements together with its own. */
export async function startSession(
  { env, cookies, request }: Visit,
  account: string,
): Promise<D1PreparedStatement[]> {
  const token = random(32);
  const time = now();
  const oldToken = cookies.get('session');
  writeCookies({ cookies }, token);
  const insert = env.DB.prepare(
    `INSERT INTO sessions (hash, account_id, made, fresh_at, seen, expires, device)
     VALUES (?1, ?2, ?3, ?3, ?3, ?4, ?5)`,
  ).bind(await sha256(token), account, time, time + LASTS.session, deviceOf(request));
  return oldToken === undefined ? [insert] : [await endSession(env.DB, oldToken), insert];
}

export const endSession = async (db: D1Database, token: string): Promise<D1PreparedStatement> =>
  db.prepare('DELETE FROM sessions WHERE hash = ?').bind(await sha256(token));

/** Ends all sessions here, unused codes, and through the list of changes also the sessions in the games. */
export const endAllSessions = (db: D1Database, account: string): D1PreparedStatement[] => [
  db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(account),
  db.prepare('DELETE FROM codes WHERE account_id = ?').bind(account),
  tellGames(db, account, 'signed_out', { before: now() }),
];

function writeCookies({ cookies }: Pick<Visit, 'cookies'>, token: string): void {
  cookies.set('session', token);
  cookies.set('in', '1');
}
