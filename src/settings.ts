const MINUTE = 60;
export const HOUR = 3600;
export const DAY = 86_400;

/** How long things last, in seconds. */
export const LASTS = {
  session: 90 * DAY,
  freshSignIn: 10 * MINUTE,
  code: MINUTE,
  flow: 10 * MINUTE,
  proof: 15 * MINUTE,
  gameVisit: 30 * MINUTE,
  entryCount: HOUR,
  betweenRenames: 30 * DAY,
  heldName: 90 * DAY,
  beforeDeletion: 7 * DAY,
  change: 365 * DAY,
} as const;

export const MOST = {
  newAccountsADay: 3000,
  /** From one address, for a school or a whole phone network behind it. */
  newAccountsPerNetworkADay: 200,
  /** From the /48 of an IPv6 address. */
  newAccountsPerSiteADay: 500,
  /** With the same Google, Discord, or Steam account, after unlinking it again. */
  newAccountsPerSignInADay: 3,
  loginsPerAccount: 10,
  passkeysPerAccount: 10,
  /** Every visit to the account page reads them all. */
  sessionsPerAccount: 30,
  /** Sign-ins and passkeys together. */
  additionsPerDay: 20,
  mergesPerDay: 3,
  entriesPerHour: 30,
  changesPerPage: 200,
} as const;

/** Everything one address may ask for, files included. The /48 of an IPv6 address gets ten times as much. */
export const DOOR = [
  { most: 600, seconds: MINUTE },
  { most: 6000, seconds: HOUR },
  { most: 30_000, seconds: DAY },
] as const;

/**
 * How many requests may be waiting for something slow, such as a provider. There is no limit on all requests in a
 * second, because attackers would use it up, and then only they would get in.
 */
export const MOST_AT_ONCE = 500;

/** How many bodies one address may be sending at the same time. */
export const MOST_UPLOADS = 50;

/** The last second of the year 9999 stands for "for good". */
export const FOREVER = 253_402_300_799;

export const now = (): number => Math.floor(Date.now() / 1000);
