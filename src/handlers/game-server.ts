import type { ChangeKind } from '../accounts/changes';
import { IS_ACTIVE, readAll } from '../database';
import { requireClient } from '../games/client-auth';
import { parseObject } from '../http/json';
import type { Visit } from '../http/visit';
import type { ProviderName } from '../../shared/answers';
import { isSame, sha256 } from '../security/hashing';
import { limitBy } from '../security/rate-limit';
import { MOST, now } from '../settings';

type CodeRow = {
  client_id: string;
  account_id: string;
  redirect_uri: string;
  challenge: string;
  expires: number;
};
type ChangeRow = { seq: number; account_id: string; kind: ChangeKind; data: string; at: number };

const oauthError = (
  visit: Visit,
  error: 'invalid_grant' | 'invalid_request' | 'unsupported_grant_type',
): Response => visit.json({ error }, 400);

export async function token(visit: Visit): Promise<Response> {
  const client = await requireClient(visit);
  await limitBy(visit.env.LIMIT_600, `token:${client.id}`);
  const form = new URLSearchParams(await visit.text('application/x-www-form-urlencoded'));
  if (form.get('grant_type') !== 'authorization_code') return oauthError(visit, 'unsupported_grant_type');
  const code = form.get('code') ?? '';
  const verifier = form.get('code_verifier') ?? '';
  if (code === '' || !/^[\w.~-]{43,128}$/u.test(verifier)) return oauthError(visit, 'invalid_request');

  const { DB } = visit.env;
  const time = now();
  // Finding the code and using it up is one step, so it can't work twice. A wrong try uses it up as well.
  const taken = await DB.prepare(
    'DELETE FROM codes WHERE hash = ? RETURNING client_id, account_id, redirect_uri, challenge, expires',
  )
    .bind(await sha256(code))
    .first<CodeRow>();
  const isGood =
    taken !== null &&
    taken.expires > time &&
    taken.client_id === client.id &&
    taken.redirect_uri === form.get('redirect_uri') &&
    isSame(taken.challenge, await sha256(verifier));
  if (!isGood) return oauthError(visit, 'invalid_grant');

  const { account_id: id } = taken;
  const [, [account], logins] = await readAll<
    [never, { id: string; username: string }, { provider: ProviderName; id: string }]
  >(
    DB,
    // First, so that a ban at this very moment already knows about the game.
    DB.prepare(
      `INSERT INTO account_clients (account_id, client_id, first)
       SELECT id, ?3, ?2 FROM accounts WHERE id = ?1 AND ${IS_ACTIVE} ON CONFLICT DO NOTHING`,
    ).bind(id, time, client.id),
    DB.prepare(`SELECT id, username FROM accounts WHERE id = ?1 AND ${IS_ACTIVE}`).bind(id, time),
    DB.prepare('SELECT provider, outer_id AS id FROM logins WHERE account_id = ? ORDER BY made').bind(id),
  );
  if (account === undefined) return oauthError(visit, 'invalid_grant');
  return visit.json({ account, ...(client.seesLogins ? { logins } : {}) });
}

export async function changes(visit: Visit): Promise<Response> {
  const client = await requireClient(visit);
  await limitBy(visit.env.LIMIT_30, `changes:${client.id}`);
  const after = visit.query('after') === '' ? 0 : Number(visit.query('after'));
  if (!Number.isSafeInteger(after) || after < 0) return oauthError(visit, 'invalid_request');

  const { DB, FEED: feed } = visit.env;
  const [rows, [newest]] = await readAll<[ChangeRow, { seq: number }]>(
    DB,
    DB.prepare(
      `SELECT seq, account_id, kind, data, at FROM changes
       WHERE seq > ? AND client_id = ? ORDER BY seq LIMIT ${MOST.changesPerPage + 1}`,
    ).bind(after, client.id),
    DB.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'changes'"),
  );
  const last = newest?.seq ?? 0;
  // The game knows a list we no longer have, because the database was restored.
  const isAnotherList = (after > 0 && visit.query('feed') !== feed) || after > last;
  if (isAnotherList) return visit.json({ feed, reset: true, last: 0, more: false, changes: [] });

  const page = rows.slice(0, MOST.changesPerPage);
  const more = rows.length > page.length;
  return visit.json({
    feed,
    reset: false,
    last: more ? (page.at(-1)?.seq ?? after) : last,
    more,
    changes: page.map(({ seq, account_id: account, kind, data, at }) => ({
      seq,
      account,
      kind,
      at,
      ...parseObject(data),
    })),
  });
}
