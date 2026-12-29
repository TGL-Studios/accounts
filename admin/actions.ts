import type { ProviderName } from '../shared/answers';
import { tellGames } from '../src/accounts/changes';
import { changeName } from '../src/accounts/renaming';
import { STANDING, type Standing } from '../src/accounts/standing';
import { usernameKey } from '../src/accounts/usernames';
import type { Database } from '../src/database';
import { gameName } from '../src/games/clients';
import { FOREVER } from '../src/settings';
import { requireSame } from './mistake';

/** A blocked name belongs to nobody, for good. */
const NOBODY = '';

export type Account = Standing & { username: string; made: number };
export type Details = { providers: ProviderName[]; passkeys: number; sessions: number; games: string[] };
export type NameState =
  | { state: 'free' | 'blocked' }
  | { state: 'used'; account: Account }
  | { state: 'held'; until: number; by: string };

export function lookUp(db: Database, name: string): NameState {
  const key = usernameKey(name);
  const account = db.get<Account>(
    `SELECT ${STANDING}, a.username, a.made
     FROM names n JOIN accounts a ON a.id = n.account_id WHERE n.key = :key AND n.held_until IS NULL`,
    { key },
  );
  if (account !== undefined) return { state: 'used', account };
  const held = db.get<{ by: string; until: number }>(
    'SELECT account_id AS by, held_until AS until FROM names WHERE key = :key',
    { key },
  );
  if (held === undefined) return { state: 'free' };
  return held.until === FOREVER ? { state: 'blocked' } : { state: 'held', ...held };
}

export function describe(db: Database, account: string): Details {
  const countIn = (table: 'passkeys' | 'sessions'): number =>
    db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE account_id = :account`, { account })?.n ??
    0;
  return {
    providers: db
      .all<{ provider: ProviderName }>('SELECT provider FROM logins WHERE account_id = :account', { account })
      .map(({ provider }) => provider),
    passkeys: countIn('passkeys'),
    sessions: countIn('sessions'),
    games: db
      .all<{ client: string }>(
        'SELECT client_id AS client FROM account_clients WHERE account_id = :account',
        { account },
      )
      .map(({ client }) => gameName(client)),
  };
}

export function ban(db: Database, id: string, until: number | null, reason: string | null): void {
  db.transaction(() => {
    const banned = db.run('UPDATE accounts SET ban_until = :until, ban_reason = :reason WHERE id = :id', {
      id,
      until: until ?? FOREVER,
      reason,
    });
    requireSame(banned === 1);
    tellGames(db, id, 'banned', { until, reason });
  });
}

export function unban(db: Database, id: string): void {
  db.transaction(() => {
    const unbanned = db.run('UPDATE accounts SET ban_until = NULL, ban_reason = NULL WHERE id = :id', { id });
    requireSame(unbanned === 1);
    tellGames(db, id, 'unbanned', {});
  });
}

/** The player can pick another name right away. */
export function forceName(db: Database, account: Account, newName: string, blocksOld: boolean): void {
  db.transaction(() => {
    const found = lookUp(db, account.username);
    requireSame(found.state === 'used' && found.account.id === account.id);
    changeName(db, account, newName, 0);
    if (blocksOld) blockName(db, account.username);
  });
}

/** A name in use stays with its player. */
export function blockName(db: Database, name: string): void {
  db.run(
    `INSERT INTO names (key, account_id, held_until) VALUES (:key, :nobody, :forever)
     ON CONFLICT (key) DO UPDATE SET account_id = excluded.account_id, held_until = excluded.held_until
     WHERE names.held_until IS NOT NULL`,
    { key: usernameKey(name), nobody: NOBODY, forever: FOREVER },
  );
}

export function freeName(db: Database, name: string): void {
  db.run('DELETE FROM names WHERE key = :key AND held_until IS NOT NULL', { key: usernameKey(name) });
}
