export type Player = { id: string; username: string };

/** Until when, in seconds. Null means for good. */
export type Ban = { until: number | null; reason: string | null };

/** What the game's server tells the page about whoever is looking at it. */
export type View = {
  /** False while the account service can't be reached. */
  canSignIn: boolean;
} & (
  { state: 'signed-out' } | ({ state: 'signed-in' } & Player) | ({ state: 'banned'; username: string } & Ban)
);

export type BannedView = Extract<View, { state: 'banned' }>;

/** How signing in went, for the page that the player comes back to. */
export type Outcome = 'in' | 'cancelled' | 'failed' | 'down';
