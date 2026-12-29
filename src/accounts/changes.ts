import type { ChangeData, ChangeKind, News, Position } from '../../sdk/src/contract';
import type { Database } from '../database';
import type { Env } from '../env';
import { parseObject } from '../http/json';
import { MOST, now } from '../settings';

type ChangeRow = { seq: number; account: string; kind: ChangeKind; data: string; at: number };

const ABOUT_BANS: readonly ChangeKind[] = ['banned', 'unbanned'];
const ABOUT_THE_ACCOUNT: readonly ChangeKind[] = ['renamed', 'signed_out', ...ABOUT_BANS];

/**
 * What no longer matters after a change, also to a game that hasn't read it yet. Without this, old names and the
 * reasons of old bans would stay in the list for a year.
 */
const REPLACES: Readonly<Record<ChangeKind, readonly ChangeKind[]>> = {
  renamed: ['renamed'],
  signed_out: ['signed_out'],
  banned: ABOUT_BANS,
  unbanned: ABOUT_BANS,
  merged: ABOUT_THE_ACCOUNT,
  deleted: ABOUT_THE_ACCOUNT,
};

/** Tells every game this account has used. The games are fixed at this moment, so it works after the account is gone. */
export function tellGames<K extends ChangeKind>(
  db: Database,
  account: string,
  kind: K,
  data: ChangeData[K],
): void {
  db.run(
    `DELETE FROM changes
     WHERE account_id = :account AND kind IN (SELECT value FROM json_each(:replaced))`,
    { account, replaced: JSON.stringify(REPLACES[kind]) },
  );
  db.run(
    `INSERT INTO changes (client_id, account_id, kind, data, at)
     SELECT client_id, account_id, :kind, :data, :now FROM account_clients WHERE account_id = :account`,
    { account, kind, data: JSON.stringify(data), now: now() },
  );
}

/** Earlier merges into `from` now lead to `into`, under the name it has from now on. */
export function updateMerges(
  db: Database,
  from: string,
  { into, username }: { into: string; username: string },
): void {
  db.run(
    `UPDATE changes SET data = json_set(data, '$.into', :into, '$.username', :username)
     WHERE kind = 'merged' AND json_extract(data, '$.into') = :from`,
    { from, into, username },
  );
}

export function dropNameFromMerges(db: Database, into: string): void {
  db.run(
    `UPDATE changes SET data = json_remove(data, '$.username')
     WHERE kind = 'merged' AND json_extract(data, '$.into') = :into`,
    { into },
  );
}

export function parsePosition(feed: string, after: string): Position | undefined {
  const seq = after === '' ? 0 : Number(after);
  return Number.isSafeInteger(seq) && seq >= 0 ? { feed, after: seq } : undefined;
}

export function readNews(
  { db, feed }: Env,
  client: string,
  known: Position,
): Omit<News, 'changes'> & { changes: object[] } {
  const newest = db.get<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'changes'")?.seq ?? 0;
  // The game knows a list we no longer have, because the database was restored.
  const isAnotherList = (known.after > 0 && known.feed !== feed) || known.after > newest;
  if (isAnotherList) return { feed, reset: true, last: 0, more: false, changes: [] };

  const rows = db.all<ChangeRow>(
    `SELECT seq, account_id AS account, kind, data, at FROM changes
     WHERE client_id = :client AND seq > :after AND seq <= :newest ORDER BY seq LIMIT :most`,
    { client, after: known.after, newest, most: MOST.changesPerPage + 1 },
  );
  const page = rows.slice(0, MOST.changesPerPage);
  const more = rows.length > page.length;
  return {
    feed,
    reset: false,
    last: more ? (page.at(-1)?.seq ?? known.after) : newest,
    more,
    changes: page.map(({ data, ...change }) => ({ ...change, ...parseObject(data) })),
  };
}
