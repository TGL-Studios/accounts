import { IS_ACTIVE, type Database } from '../database';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { random, sha256 } from '../security/hashing';
import { DAY, LASTS, MOST, now } from '../settings';
import { tellGames } from './changes';
import { deviceOf } from './device';

export type Session = { hash: string; account: string; username: string; namedAt: number; isFresh: boolean };

type SessionRow = { account: string; username: string; namedAt: number; freshAt: number; seen: number };

/** Moves the end of the session at most once a day, so that visits cost no writes. */
export function findSession({ env, cookies }: Visit): Session | undefined {
  const token = cookies.get('session');
  if (token === undefined) return undefined;
  const hash = sha256(token);
  const time = now();
  const row = env.db.get<SessionRow>(
    `SELECT s.account_id AS account, s.fresh_at AS freshAt, s.seen, a.username, a.named_at AS namedAt
     FROM sessions s JOIN accounts a ON a.id = s.account_id
     WHERE s.hash = :hash AND s.expires > :now AND ${IS_ACTIVE}`,
    { hash, now: time },
  );
  if (row === undefined) {
    cookies.drop('session', 'in');
    return undefined;
  }
  const { freshAt, seen, ...found } = row;
  if (seen < time - DAY) {
    env.db.run('UPDATE sessions SET seen = :now, expires = :expires WHERE hash = :hash', {
      hash,
      now: time,
      expires: time + LASTS.session,
    });
    writeCookies(cookies, token);
  }
  return { ...found, hash, isFresh: freshAt > time - LASTS.freshSignIn };
}

export function requireSession(visit: Visit): Session {
  const session = findSession(visit);
  if (session === undefined) throw new Refusal('signed-out', 401);
  return session;
}

export function requireFreshSession(visit: Visit): Session {
  const session = requireSession(visit);
  if (!session.isFresh) throw new Refusal('not-fresh', 403);
  return session;
}

/** Replaces the session of this browser. The caller runs it in a transaction. */
export function startSession({ env: { db }, cookies, request }: Visit, account: string): void {
  const oldToken = cookies.get('session');
  if (oldToken !== undefined) endSession(db, oldToken);
  const token = random(32);
  const hash = sha256(token);
  const time = now();
  db.run(
    `INSERT INTO sessions (hash, account_id, made, fresh_at, seen, expires, device)
     VALUES (:hash, :account, :now, :now, :now, :expires, :device)`,
    { hash, account, now: time, expires: time + LASTS.session, device: deviceOf(request) },
  );
  db.run(
    `DELETE FROM sessions WHERE hash IN (
       SELECT hash FROM sessions WHERE account_id = :account AND hash <> :hash
       ORDER BY seen DESC LIMIT -1 OFFSET :others)`,
    { account, hash, others: MOST.sessionsPerAccount - 1 },
  );
  writeCookies(cookies, token);
}

export function endSession(db: Database, token: string): void {
  db.run('DELETE FROM sessions WHERE hash = :hash', { hash: sha256(token) });
}

/** Ends all sessions here, unused codes, and through the list of changes also the sessions in the games. */
export function endAllSessions(db: Database, account: string): void {
  db.run('DELETE FROM sessions WHERE account_id = :account', { account });
  db.run('DELETE FROM codes WHERE account_id = :account', { account });
  tellGames(db, account, 'signed_out', { before: now() });
}

function writeCookies(cookies: Visit['cookies'], token: string): void {
  cookies.set('session', token);
  cookies.set('in', '1');
}
