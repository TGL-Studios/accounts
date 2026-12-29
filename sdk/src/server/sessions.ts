import type { Ban, Player } from '../view.ts';
import { DAY, now } from './clock.ts';
import { newToken, sha256 } from './crypto.ts';
import type { Tables } from './tables.ts';

export const SESSION_LASTS: number = 90 * DAY;
const MOST_PER_ACCOUNT = 30;

export type Session = { player: Player; ban: Ban | undefined; until: number };

type Row = Player & { isBanned: number; banUntil: number | null; banReason: string | null; until: number };

export class Sessions {
  readonly #tables: Tables;

  constructor(tables: Tables) {
    this.#tables = tables;
  }

  /** A banned player's session stays. That way the game knows who is banned without asking the account service. */
  get(token: string | undefined): Session | undefined {
    if (token === undefined) return undefined;
    const time = now();
    const row = this.#tables.get<Row>(
      `SELECT account.id, username, is_banned AS isBanned, ban_until AS banUntil, ban_reason AS banReason, until
       FROM tgl_sessions JOIN tgl_accounts AS account ON account.id = tgl_sessions.account
       WHERE hash = :hash AND until > :time`,
      { hash: sha256(token), time },
    );
    if (row === undefined) return undefined;
    const isBanned = row.isBanned === 1 && (row.banUntil === null || row.banUntil > time);
    return {
      player: { id: row.id, username: row.username },
      ban: isBanned ? { until: row.banUntil, reason: row.banReason } : undefined,
      until: row.until,
    };
  }

  /** `began` is the time on the service's clock, because that is what "sign out everywhere" goes by. */
  start(account: string, began: number): string {
    const token = newToken();
    this.#tables.run(
      'INSERT INTO tgl_sessions (hash, account, began, until) VALUES (:hash, :account, :began, :until)',
      { hash: sha256(token), account, began, until: now() + SESSION_LASTS },
    );
    this.#tables.run(
      `DELETE FROM tgl_sessions WHERE account = :account AND hash NOT IN (
         SELECT hash FROM tgl_sessions WHERE account = :account ORDER BY began DESC, rowid DESC LIMIT :most)`,
      { account, most: MOST_PER_ACCOUNT },
    );
    return token;
  }

  /** Returns false if it was already extended in the last day. */
  extend(token: string, { until }: Session): boolean {
    const longest = now() + SESSION_LASTS;
    if (until > longest - DAY) return false;
    this.#tables.run('UPDATE tgl_sessions SET until = :longest WHERE hash = :hash', {
      longest,
      hash: sha256(token),
    });
    return true;
  }

  end(token: string | undefined): void {
    if (token === undefined) return;
    this.#tables.run('DELETE FROM tgl_sessions WHERE hash = :hash', { hash: sha256(token) });
  }

  endBefore(account: string, before: number): void {
    this.#tables.run('DELETE FROM tgl_sessions WHERE account = :account AND began <= :before', {
      account,
      before,
    });
  }

  endAll(account: string): void {
    this.#tables.run('DELETE FROM tgl_sessions WHERE account = :account', { account });
  }

  tidy(): void {
    this.#tables.run('DELETE FROM tgl_sessions WHERE until <= :time', { time: now() });
  }
}
