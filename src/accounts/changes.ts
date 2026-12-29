import type { ChangeData, ChangeKind, News, Position } from '../../sdk/src/contract';
import type { Database } from '../database';
import type { Env } from '../env';
import { MOST, now } from '../settings';

type ChangeRow = { seq: number; account: string; kind: ChangeKind; data: string; at: number };

const ABOUT_BANS: readonly ChangeKind[] = ['banned', 'unbanned'];
const ABOUT_THE_ACCOUNT: readonly ChangeKind[] = ['renamed', 'signed_out', ...ABOUT_BANS];

const REPLACES: Readonly<Record<ChangeKind, readonly ChangeKind[]>> = {
  renamed: ['renamed'],
  signed_out: ['signed_out'],
  banned: ABOUT_BANS,
  unbanned: ABOUT_BANS,
  merged: ABOUT_THE_ACCOUNT,
  deleted: ABOUT_THE_ACCOUNT,
};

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

const newestChange = (db: Database): number =>
  db.one<{ seq: number }>("SELECT COALESCE(MAX(seq), 0) AS seq FROM sqlite_sequence WHERE name = 'changes'")
    .seq;

function toAnswer({ data, ...change }: ChangeRow): object {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- tellGames wrote it.
  return { ...change, ...(JSON.parse(data) as ChangeData[ChangeKind]) };
}

export function readNews(
  { db, feed }: Env,
  client: string,
  known: Position,
): Omit<News, 'changes'> & { changes: object[] } {
  const newest = newestChange(db);
  const isAnotherList = (known.after > 0 && known.feed !== feed) || known.after > newest;
  if (isAnotherList) return { feed, reset: true, last: 0, more: false, changes: [] };

  const rows = db.all<ChangeRow>(
    `SELECT seq, account_id AS account, kind, data, at FROM changes
     WHERE client_id = :client AND seq > :after AND seq <= :newest ORDER BY seq LIMIT :most`,
    { client, after: known.after, newest, most: MOST.changesPerPage + 1 },
  );
  const next = rows[MOST.changesPerPage];
  return {
    feed,
    reset: false,
    last: next === undefined ? newest : next.seq - 1,
    more: next !== undefined,
    changes: rows.slice(0, MOST.changesPerPage).map((row) => toAnswer(row)),
  };
}
