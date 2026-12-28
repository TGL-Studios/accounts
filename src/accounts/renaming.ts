import { LASTS, now } from '../settings';
import { tellGames } from './changes';
import { usernameKey } from './usernames';

export type Renaming = {
  account: string;
  oldName: string;
  newName: string;
  /** The last change must not be later than this. */
  changedBefore: number;
  /** What to remember as the time of this change. */
  changedAt: number;
};

/** Fails at `accounts.named_at` if it is too early, and at `accounts.username` if somebody else has the name. */
export function changeName(
  db: D1Database,
  { account, oldName, newName, changedBefore, changedAt }: Renaming,
): D1PreparedStatement[] {
  const time = now();
  const [newKey, oldKey] = [usernameKey(newName), usernameKey(oldName)];
  return [
    // An old name of this account can be taken back at any time.
    db
      .prepare(
        `INSERT INTO names (key, account_id, held_until) SELECT ?1, id, NULL FROM accounts WHERE id = ?2
         ON CONFLICT (key) DO UPDATE SET account_id = excluded.account_id, held_until = NULL
         WHERE names.account_id = excluded.account_id OR names.held_until <= ?3`,
      )
      .bind(newKey, account, time),
    db
      .prepare(
        `UPDATE accounts SET
           named_at = CASE WHEN named_at <= ?4 AND username = ?6 THEN ?5 END,
           username = (SELECT ?1 FROM names WHERE key = ?2 AND account_id = ?3 AND held_until IS NULL)
         WHERE id = ?3`,
      )
      .bind(newName, newKey, account, changedBefore, changedAt, oldName),
    // With only other capitals, both keys are the same and nothing has to be held.
    db
      .prepare('UPDATE names SET held_until = ? WHERE key = ? AND account_id = ? AND key <> ?')
      .bind(time + LASTS.heldName, oldKey, account, newKey),
    tellGames(db, account, 'renamed', { username: newName }),
  ];
}
