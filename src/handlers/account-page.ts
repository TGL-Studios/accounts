import type { AccountView, ProviderName } from '../../shared/answers';
import { referenceTo, SESSION_REFERENCE } from '../accounts/references';
import { requireSession } from '../accounts/sessions';
import { readAll } from '../database';
import { gameName } from '../games/clients';
import { findGameVisit } from '../games/visits';
import type { Visit } from '../http/visit';
import { limitBy } from '../security/rate-limit';
import { LASTS, now } from '../settings';

const MOST_SESSIONS_SHOWN = 50;

type LoginRow = { provider: ProviderName; outer_id: string; made: number };
type PasskeyRow = { id: string; device: string; made: number };
type SessionRow = { ref: string; device: string; seen: number; here: number };
type GameRow = { client_id: string };

export async function accountPage(visit: Visit): Promise<Response> {
  const session = await requireSession(visit);
  await limitBy(visit.env.LIMIT_60, `me:${session.hash}`);
  const { DB } = visit.env;
  const { account } = session;
  const [logins, passkeys, sessions, games] = await readAll<[LoginRow, PasskeyRow, SessionRow, GameRow]>(
    DB,
    DB.prepare('SELECT provider, outer_id, made FROM logins WHERE account_id = ? ORDER BY made').bind(
      account,
    ),
    DB.prepare('SELECT id, device, made FROM passkeys WHERE account_id = ? ORDER BY made').bind(account),
    DB.prepare(
      `SELECT ${SESSION_REFERENCE} AS ref, device, seen, hash = ?3 AS here FROM sessions
       WHERE account_id = ?1 AND expires > ?2 ORDER BY seen DESC LIMIT ${MOST_SESSIONS_SHOWN}`,
    ).bind(account, now(), session.hash),
    DB.prepare('SELECT client_id FROM account_clients WHERE account_id = ? ORDER BY first').bind(account),
  );
  const game = await findGameVisit(visit);
  const view: AccountView = {
    username: session.username,
    renameAt: session.namedAt === 0 ? 0 : session.namedAt + LASTS.betweenRenames,
    fresh: session.isFresh,
    game: game === undefined ? null : gameName(game.client),
    logins: await Promise.all(
      logins.map(async ({ provider, outer_id: outerId, made }) => ({
        ref: await referenceTo(account, provider, outerId),
        provider,
        made,
      })),
    ),
    passkeys: await Promise.all(
      passkeys.map(async ({ id, device, made }) => ({
        ref: await referenceTo(account, 'passkey', id),
        device,
        made,
      })),
    ),
    sessions: sessions.map(({ here, ...shown }) => ({ ...shown, here: here === 1 })),
    games: games.map(({ client_id: clientId }) => gameName(clientId)),
  };
  return visit.json(view);
}
