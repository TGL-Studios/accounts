const MINUTE = 60;
export const HOUR = 3600;
export const DAY = 86_400;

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
  newAccountsPerNetworkADay: 200,
  newAccountsPerSiteADay: 500,
  newAccountsPerSignInADay: 3,
  loginsPerAccount: 10,
  passkeysPerAccount: 10,
  sessionsPerAccount: 30,
  additionsPerDay: 20,
  mergesPerDay: 3,
  entriesPerHour: 30,
  changesPerPage: 200,
} as const;

export const DOOR = [
  { most: 600, seconds: MINUTE },
  { most: 6000, seconds: HOUR },
  { most: 30_000, seconds: DAY },
] as const;

export const MOST_WAITING = 500;

export const MOST_UPLOADS = 50;

export const FOREVER = Date.UTC(9999, 11, 31, 23, 59, 59) / 1000;

export const now = (): number => Math.floor(Date.now() / 1000);
