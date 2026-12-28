import { now } from '../settings';

export type ChangeData = {
  renamed: { username: string };
  signed_out: { before: number };
  /** Null means for good. */
  banned: { until: number | null };
  unbanned: Record<string, never>;
  merged: { into: string; username: string };
  deleted: Record<string, never>;
};
export type ChangeKind = keyof ChangeData;

/** Tells every game this account has used. The games are fixed at this moment, so it works after the account is gone. */
export const tellGames = <K extends ChangeKind>(
  db: D1Database,
  account: string,
  kind: K,
  data: ChangeData[K],
): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO changes (client_id, account_id, kind, data, at)
       SELECT client_id, account_id, ?2, ?3, ?4 FROM account_clients WHERE account_id = ?1`,
    )
    .bind(account, kind, JSON.stringify(data), now());
