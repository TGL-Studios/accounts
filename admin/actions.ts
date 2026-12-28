import type { ProviderName } from '../shared/answers';
import { tellGames } from '../src/accounts/changes';
import { changeName } from '../src/accounts/renaming';
import { usernameKey } from '../src/accounts/usernames';
import { readAll } from '../src/database';
import { gameName } from '../src/games/clients';
import { FOREVER } from '../src/settings';

/** A blocked name belongs to nobody, for good. */
const NOBODY = '';

export type Account = {
  id: string;
  username: string;
  made: number;
  delete_at: number | null;
  ban_until: number | null;
  ban_reason: string | null;
};
export type Details = { providers: ProviderName[]; passkeys: number; sessions: number; games: string[] };
export type NameState =
  | { state: 'free' | 'blocked' }
  | { state: 'used'; account: Account }
  | { state: 'held'; until: number; by: string };

export async function lookUp(db: D1Database, name: string): Promise<NameState> {
  const key = usernameKey(name);
  const [[held], [account]] = await readAll<[{ account_id: string; held_until: number | null }, Account]>(
    db,
    db.prepare('SELECT account_id, held_until FROM names WHERE key = ?').bind(key),
    db
      .prepare(
        `SELECT a.id, a.username, a.made, a.delete_at, a.ban_until, a.ban_reason
         FROM names n JOIN accounts a ON a.id = n.account_id WHERE n.key = ? AND n.held_until IS NULL`,
      )
      .bind(key),
  );
  if (account !== undefined) return { state: 'used', account };
  if (held === undefined) return { state: 'free' };
  const until = held.held_until ?? FOREVER;
  return until === FOREVER ? { state: 'blocked' } : { state: 'held', until, by: held.account_id };
}

export async function describe(db: D1Database, account: string): Promise<Details> {
  const [logins, [passkeys], [sessions], games] = await readAll<
    [{ provider: ProviderName }, { n: number }, { n: number }, { client_id: string }]
  >(
    db,
    db.prepare('SELECT provider FROM logins WHERE account_id = ?').bind(account),
    db.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE account_id = ?').bind(account),
    db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?').bind(account),
    db.prepare('SELECT client_id FROM account_clients WHERE account_id = ?').bind(account),
  );
  return {
    providers: logins.map(({ provider }) => provider),
    passkeys: passkeys?.n ?? 0,
    sessions: sessions?.n ?? 0,
    games: games.map(({ client_id: id }) => gameName(id)),
  };
}

export async function ban(
  db: D1Database,
  account: string,
  until: number | null,
  reason: string | null,
): Promise<void> {
  await db.batch([
    db
      .prepare('UPDATE accounts SET ban_until = ?, ban_reason = ? WHERE id = ?')
      .bind(until ?? FOREVER, reason, account),
    tellGames(db, account, 'banned', { until }),
  ]);
}

export async function unban(db: D1Database, account: string): Promise<void> {
  await db.batch([
    db.prepare('UPDATE accounts SET ban_until = NULL, ban_reason = NULL WHERE id = ?').bind(account),
    tellGames(db, account, 'unbanned', {}),
  ]);
}

/** The player can pick another name right away. */
export async function forceName(
  db: D1Database,
  { id, username }: Account,
  newName: string,
  blocksOld: boolean,
): Promise<void> {
  const change = changeName(db, {
    account: id,
    oldName: username,
    newName,
    changedBefore: FOREVER,
    changedAt: 0,
  });
  const block = db
    .prepare('UPDATE names SET account_id = ?, held_until = ? WHERE key = ? AND held_until IS NOT NULL')
    .bind(NOBODY, FOREVER, usernameKey(username));
  await db.batch(blocksOld ? [...change, block] : change);
}

export async function blockName(db: D1Database, name: string): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `INSERT INTO names (key, account_id, held_until) VALUES (?1, ?2, ?3)
       ON CONFLICT (key) DO UPDATE SET account_id = excluded.account_id, held_until = excluded.held_until
       WHERE names.held_until IS NOT NULL`,
    )
    .bind(usernameKey(name), NOBODY, FOREVER)
    .run();
  return meta.changes > 0;
}

export async function freeName(db: D1Database, name: string): Promise<boolean> {
  const { meta } = await db
    .prepare('DELETE FROM names WHERE key = ? AND held_until IS NOT NULL')
    .bind(usernameKey(name))
    .run();
  return meta.changes > 0;
}
