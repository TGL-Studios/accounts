import type { AccountView, ProviderName } from '../../shared/answers';
import { referenceTo, SESSION_REFERENCE } from '../accounts/references';
import { requireSession } from '../accounts/sessions';
import { CLIENTS, type ClientId } from '../games/clients';
import { findGameVisit } from '../games/visits';
import type { Visit } from '../http/visit';
import { limitBy } from '../security/limits';
import { LASTS, now } from '../settings';

type LoginRow = { provider: ProviderName; outerId: string; made: number };
type PasskeyRow = { id: string; device: string; made: number };
type SessionRow = { ref: string; device: string; seen: number; here: number };

export function accountPage(visit: Visit): Response {
  const { account, hash, username, namedAt, isFresh } = requireSession(visit);
  limitBy(visit.env, `me:${hash}`, 60);
  const { db } = visit.env;
  const logins = db.all<LoginRow>(
    'SELECT provider, outer_id AS outerId, made FROM logins WHERE account_id = :account ORDER BY made',
    { account },
  );
  const passkeys = db.all<PasskeyRow>(
    'SELECT id, device, made FROM passkeys WHERE account_id = :account ORDER BY made',
    { account },
  );
  const sessions = db.all<SessionRow>(
    `SELECT ${SESSION_REFERENCE} AS ref, device, seen, hash = :hash AS here FROM sessions
     WHERE account_id = :account AND expires > :now ORDER BY seen DESC`,
    { account, hash, now: now() },
  );
  const games = db.all<{ client: ClientId }>(
    'SELECT client_id AS client FROM account_clients WHERE account_id = :account ORDER BY first',
    { account },
  );
  const game = findGameVisit(visit);
  const view: AccountView = {
    username,
    renameAt: namedAt === 0 ? 0 : namedAt + LASTS.betweenRenames,
    fresh: isFresh,
    game: game === undefined ? null : CLIENTS[game.client].name,
    logins: logins.map(({ provider, outerId, made }) => ({
      ref: referenceTo(account, provider, outerId),
      provider,
      made,
    })),
    passkeys: passkeys.map(({ id, ...shown }) => ({ ...shown, ref: referenceTo(account, 'passkey', id) })),
    sessions: sessions.map(({ here, ...shown }) => ({ ...shown, here: here === 1 })),
    games: games.map(({ client }) => CLIENTS[client].name),
  };
  return visit.json(view);
}
