import type { Login, Welcome } from '../../sdk/src/contract';
import { parsePosition, readNews } from '../accounts/changes';
import { IS_ACTIVE } from '../database';
import type { Env } from '../env';
import { requireClient } from '../games/client-auth';
import type { Client } from '../games/clients';
import { takeCode } from '../games/codes';
import type { Visit } from '../http/visit';
import { limitBy } from '../security/limits';
import { now } from '../settings';

const oauthError = (
  visit: Visit,
  error: 'invalid_grant' | 'invalid_request' | 'unsupported_grant_type',
): Response => visit.json({ error }, 400);

export async function token(visit: Visit): Promise<Response> {
  const client = requireClient(visit);
  const { env } = visit;
  limitBy(env, `token:${client.id}`, 3000);
  const form = new URLSearchParams(await visit.text('application/x-www-form-urlencoded'));
  if (form.get('grant_type') !== 'authorization_code') return oauthError(visit, 'unsupported_grant_type');
  const code = form.get('code') ?? '';
  const verifier = form.get('code_verifier') ?? '';
  const position = parsePosition(form.get('feed') ?? '', form.get('after') ?? '');
  const isComplete = code !== '' && /^[\w.~-]{43,128}$/u.test(verifier) && position !== undefined;
  if (!isComplete) return oauthError(visit, 'invalid_request');

  return env.db.transaction(() => {
    const id = takeCode(env.db, client, { code, verifier, redirectUri: form.get('redirect_uri') });
    const welcome = id === undefined ? undefined : welcomePlayer(env, client, id);
    if (welcome === undefined) return oauthError(visit, 'invalid_grant');
    // The game hears what happened to this player before it lets them in, without asking a second time.
    return visit.json(form.has('after') ? { ...welcome, news: readNews(env, client.id, position) } : welcome);
  });
}

/** From now on, the game hears about changes to this account. */
function welcomePlayer({ db }: Env, client: Client, id: string): Omit<Welcome, 'news'> | undefined {
  const time = now();
  const account = db.get<Welcome['account']>(
    `SELECT id, username FROM accounts WHERE id = :id AND ${IS_ACTIVE}`,
    { id, now: time },
  );
  if (account === undefined) return undefined;
  db.run(
    `INSERT INTO account_clients (account_id, client_id, first) VALUES (:id, :client, :now)
     ON CONFLICT DO NOTHING`,
    { id, client: client.id, now: time },
  );
  if (!client.seesLogins) return { account, at: time };
  const logins = db.all<Login>(
    'SELECT provider, outer_id AS id FROM logins WHERE account_id = :id ORDER BY made',
    { id },
  );
  return { account, at: time, logins };
}

export function changes(visit: Visit): Response {
  const client = requireClient(visit);
  limitBy(visit.env, `changes:${client.id}`, 60);
  const position = parsePosition(visit.query('feed'), visit.query('after'));
  if (position === undefined) return oauthError(visit, 'invalid_request');
  return visit.json(readNews(visit.env, client.id, position));
}
