import type { Database } from '../database';
import { Refusal } from '../http/refusal';
import { LASTS, now } from '../settings';
import { tellGames, updateMerges } from './changes';
import { usernameKey } from './usernames';

/** An old name of this account can be taken back at any time. */
export function takeName(db: Database, account: string, name: string): void {
  const taken = db.run(
    `INSERT INTO names (key, account_id, held_until) VALUES (:key, :account, NULL)
     ON CONFLICT (key) DO UPDATE SET account_id = excluded.account_id, held_until = NULL
     WHERE account_id = excluded.account_id OR held_until <= :now`,
    { key: usernameKey(name), account, now: now() },
  );
  if (taken === 0) throw new Refusal('name-taken', 409);
}

/** `namedAt` is what to remember as the time of this change. The caller runs it in a transaction. */
export function changeName(
  db: Database,
  { id, username }: { id: string; username: string },
  newName: string,
  namedAt: number,
): void {
  takeName(db, id, newName);
  db.run('UPDATE accounts SET username = :newName, named_at = :namedAt WHERE id = :id', {
    id,
    newName,
    namedAt,
  });
  // With only other capitals, both names have the same key, and nothing has to be held.
  if (usernameKey(newName) !== usernameKey(username))
    db.run('UPDATE names SET held_until = :until WHERE key = :key', {
      key: usernameKey(username),
      until: now() + LASTS.heldName,
    });
  tellGames(db, id, 'renamed', { username: newName });
  updateMerges(db, id, { into: id, username: newName });
}
