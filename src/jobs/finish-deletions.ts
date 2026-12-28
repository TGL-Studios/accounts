import { barSignIn } from '../accounts/bans';
import { tellGames } from '../accounts/changes';
import { banOf, type Standing } from '../accounts/standing';
import { usernameKey } from '../accounts/usernames';
import type { ProviderName } from '../../shared/answers';
import { LASTS, now } from '../settings';

const MOST_AT_ONCE = 20;

type Leaving = Standing & { username: string };

export async function finishDeletions(env: Env): Promise<number> {
  const { results } = await env.DB.prepare(
    'SELECT id, username, delete_at, ban_until, ban_reason FROM accounts WHERE delete_at <= ? LIMIT ?',
  )
    .bind(now(), MOST_AT_ONCE)
    .all<Leaving>();
  // One after the other, because D1 runs one thing at a time anyway.
  for (const account of results) {
    // oxlint-disable-next-line no-await-in-loop
    await env.DB.batch([...(await keepBan(env, account)), ...forget(env.DB, account)]);
  }
  return results.length;
}

async function keepBan(env: Env, account: Leaving): Promise<D1PreparedStatement[]> {
  const ban = banOf(account);
  if (ban === undefined) return [];
  const { results } = await env.DB.prepare(
    'SELECT provider, outer_id AS outerId FROM logins WHERE account_id = ?',
  )
    .bind(account.id)
    .all<{ provider: ProviderName; outerId: string }>();
  return Promise.all(results.map((login) => barSignIn(env, login, ban)));
}

const forget = (db: D1Database, { id, username }: Leaving): D1PreparedStatement[] => [
  // No old change may keep the name. A merge stays without it, because a game may still have to move its data.
  db.prepare("DELETE FROM changes WHERE account_id = ? AND kind = 'renamed'").bind(id),
  db
    .prepare(
      `UPDATE changes SET data = json_remove(data, '$.username')
       WHERE kind = 'merged' AND json_extract(data, '$.into') = ?`,
    )
    .bind(id),
  tellGames(db, id, 'deleted', {}),
  db
    .prepare('UPDATE names SET held_until = ? WHERE key = ? AND account_id = ?')
    .bind(now() + LASTS.heldName, usernameKey(username), id),
  db.prepare('DELETE FROM accounts WHERE id = ?').bind(id),
];
