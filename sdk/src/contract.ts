/** What a game's server and the account service tell each other. The service uses these types as well. Times are in seconds. */

export type ChangeData = {
  renamed: { username: string };
  signed_out: { before: number };
  /** Null means for good. */
  banned: { until: number | null; reason: string | null };
  unbanned: object;
  /** Without a name if the other account has been deleted since. */
  merged: { into: string; username?: string };
  deleted: object;
};
export type ChangeKind = keyof ChangeData;
export type Change = {
  [Kind in ChangeKind]: { seq: number; account: string; kind: Kind; at: number } & ChangeData[Kind];
}[ChangeKind];

/** How far a game has read the list of changes. */
export type Position = { feed: string; after: number };

export type News = {
  feed: string;
  /** The game's position means nothing here, because the database was restored. It has to start over from 0. */
  reset: boolean;
  last: number;
  more: boolean;
  changes: Change[];
};

export type Login = { provider: string; id: string };

export type Welcome = {
  account: { id: string; username: string };
  at: number;
  /** Only for games that still move old players over. */
  logins?: Login[];
  /** Only if the game said how far it has read. */
  news?: News;
};
