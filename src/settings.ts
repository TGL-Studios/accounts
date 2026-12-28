const MINUTE = 60;
export const DAY = 86_400;

/** How long things last, in seconds. */
export const LASTS = {
  session: 90 * DAY,
  freshSignIn: 10 * MINUTE,
  code: MINUTE,
  flow: 10 * MINUTE,
  proof: 15 * MINUTE,
  gameVisit: 30 * MINUTE,
  betweenRenames: 30 * DAY,
  heldName: 90 * DAY,
  beforeDeletion: 7 * DAY,
  change: 365 * DAY,
} as const;

export const MOST = {
  loginsPerAccount: 10,
  passkeysPerAccount: 10,
  mergesPerDay: 3,
  changesPerPage: 200,
} as const;

/** The last second of the year 9999 stands for "for good". */
export const FOREVER = 253_402_300_799;

export const now = (): number => Math.floor(Date.now() / 1000);

export function today(): { day: number; expires: number } {
  const day = Math.floor(now() / DAY);
  return { day, expires: (day + 2) * DAY };
}
