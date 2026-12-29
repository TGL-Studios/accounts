import { setImmediate } from 'node:timers/promises';
import type { ProviderName } from '../../shared/answers';
import { barSignIn } from '../accounts/bans';
import { dropNameFromMerges, tellGames } from '../accounts/changes';
import { banOf, STANDING, type Standing } from '../accounts/standing';
import { usernameKey } from '../accounts/usernames';
import type { Env } from '../env';
import { LASTS, now } from '../settings';

const MOST_AT_ONCE = 2000;

type Leaving = Standing & { username: string };

/** One at a time, and other requests get their turn in between. */
export async function finishDeletions(env: Env): Promise<number> {
  const due = env.db.all<{ id: string }>('SELECT id FROM accounts WHERE delete_at <= :now LIMIT :most', {
    now: now(),
    most: MOST_AT_ONCE,
  });
  for (const { id } of due) {
    finishDeletion(env, id);
    // oxlint-disable-next-line no-await-in-loop
    await setImmediate();
  }
  return due.length;
}

function finishDeletion(env: Env, id: string): void {
  env.db.transaction(() => {
    // Read again, because the player may have come back, or been banned, a moment ago.
    const account = env.db.get<Leaving>(
      `SELECT ${STANDING}, a.username FROM accounts a WHERE a.id = :id AND a.delete_at <= :now`,
      { id, now: now() },
    );
    if (account === undefined) return;
    keepBan(env, account);
    forget(env, account);
  });
}

function keepBan(env: Env, account: Leaving): void {
  const ban = banOf(account);
  if (ban === undefined) return;
  const logins = env.db.all<{ provider: ProviderName; outerId: string }>(
    'SELECT provider, outer_id AS outerId FROM logins WHERE account_id = :id',
    { id: account.id },
  );
  for (const { provider, outerId } of logins) barSignIn(env, provider, outerId, ban);
}

function forget({ db }: Env, { id, username }: Leaving): void {
  // The merge itself stays, because a game may still have to move its data.
  dropNameFromMerges(db, id);
  tellGames(db, id, 'deleted', {});
  db.run('UPDATE names SET held_until = :until WHERE key = :key', {
    key: usernameKey(username),
    until: now() + LASTS.heldName,
  });
  db.run('DELETE FROM accounts WHERE id = :id', { id });
}
