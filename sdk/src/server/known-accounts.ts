import type { Change, Welcome } from '../contract.ts';
import type { Moves } from './moves.ts';
import type { Sessions } from './sessions.ts';
import type { Tables } from './tables.ts';

/** How far the service's clock may be set back. */
const CLOCK_SLACK = 60;

/** The accounts that have signed in here. */
export class KnownAccounts {
  readonly #tables: Tables;
  readonly #sessions: Sessions;
  readonly #moves: Moves;

  constructor(tables: Tables, sessions: Sessions, moves: Moves) {
    this.#tables = tables;
    this.#sessions = sessions;
    this.#moves = moves;
  }

  /** The service lets no banned player in, so a ban that is still noted here is over. */
  welcome({ id, username }: Welcome['account'], at: number): void {
    this.#tables.run(
      `INSERT INTO tgl_accounts (id, username, seen) VALUES (:id, :username, :at)
       ON CONFLICT (id) DO UPDATE SET
         username = excluded.username, seen = excluded.seen, is_banned = 0, ban_until = NULL, ban_reason = NULL`,
      { id, username, at },
    );
  }

  /** Returns false if the change is about nobody we know, or older than what we know. */
  apply(change: Change): boolean {
    const { account: id } = change;
    const known = this.#tables.get<{ seen: number }>('SELECT seen FROM tgl_accounts WHERE id = :id', { id });
    if (known === undefined) return false;
    if (change.kind === 'merged') {
      this.#merge(id, change);
    } else if (change.kind === 'deleted') {
      this.#forget(id);
      this.#moves.add(id, null);
    } else {
      // After a reset, the list starts over with changes that a later sign-in has already made up for.
      if (change.at < known.seen - CLOCK_SLACK) return false;
      this.#update(id, change);
    }
    return true;
  }

  #update(id: string, change: Exclude<Change, { kind: 'merged' | 'deleted' }>): void {
    switch (change.kind) {
      case 'renamed':
        this.#tables.run('UPDATE tgl_accounts SET username = :username WHERE id = :id', {
          id,
          username: change.username,
        });
        break;
      case 'signed_out':
        this.#sessions.endBefore(id, change.before);
        break;
      case 'banned':
        this.#tables.run(
          'UPDATE tgl_accounts SET is_banned = 1, ban_until = :until, ban_reason = :reason WHERE id = :id',
          { id, until: change.until, reason: change.reason },
        );
        break;
      case 'unbanned':
        this.#tables.run(
          'UPDATE tgl_accounts SET is_banned = 0, ban_until = NULL, ban_reason = NULL WHERE id = :id',
          { id },
        );
        break;
    }
  }

  #merge(id: string, { into, username, at }: Extract<Change, { kind: 'merged' }>): void {
    this.#forget(id);
    // Without a name, that account is deleted as well, and the change that says so comes later in the list.
    this.#tables.run(
      `INSERT INTO tgl_accounts (id, username, seen) VALUES (:into, :username, :at)
       ON CONFLICT (id) DO UPDATE SET username = excluded.username WHERE excluded.username <> ''`,
      { into, username: username ?? '', at },
    );
    this.#moves.add(id, into);
  }

  #forget(id: string): void {
    this.#sessions.endAll(id);
    this.#tables.run('DELETE FROM tgl_accounts WHERE id = :id', { id });
  }
}
