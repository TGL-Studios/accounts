export type Player = { id: string; username: string };

export type Ban = { until: number | null; reason: string | null };

export type View = {
  canSignIn: boolean;
} & (
  { state: 'signed-out' } | ({ state: 'signed-in' } & Player) | ({ state: 'banned'; username: string } & Ban)
);

export type BannedView = Extract<View, { state: 'banned' }>;

export type Outcome = 'in' | 'cancelled' | 'failed' | 'down';
