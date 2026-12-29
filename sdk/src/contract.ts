export type ChangeData = {
  renamed: { username: string };
  signed_out: { before: number };
  banned: { until: number | null; reason: string | null };
  unbanned: object;
  merged: { into: string; username?: string };
  deleted: object;
};
export type ChangeKind = keyof ChangeData;
export type Change = {
  [Kind in ChangeKind]: { seq: number; account: string; kind: Kind; at: number } & ChangeData[Kind];
}[ChangeKind];

export type Position = { feed: string; after: number };

export type News = {
  feed: string;
  reset: boolean;
  last: number;
  more: boolean;
  changes: Change[];
};

export type Login = { provider: string; id: string };

export type Welcome = {
  account: { id: string; username: string };
  at: number;
  logins?: Login[];
  news?: News;
};
