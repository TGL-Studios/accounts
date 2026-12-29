import type { Database } from '../database';
import { Refusal } from '../http/refusal';
import { DAY, LASTS, MOST, now } from '../settings';

/** Returns false, and counts nothing, once there were too many. */
function countUp(db: Database, key: string, { most, expires }: { most: number; expires: number }): boolean {
  const changed = db.run(
    `INSERT INTO counters (key, count, expires) VALUES (:key, 1, :expires)
     ON CONFLICT (key) DO UPDATE SET
       count = iif(expires <= :now, 1, count + 1),
       expires = iif(expires <= :now, excluded.expires, expires)
     WHERE expires <= :now OR count < :most`,
    { key, expires, most, now: now() },
  );
  return changed > 0;
}

/** Counts a sign-in, or a way on to a game. Without a limit, one player could write rows without end. */
export function countEntry(db: Database, account: string): void {
  const expires = now() + LASTS.entryCount;
  if (!countUp(db, `enter:${account}`, { most: MOST.entriesPerHour, expires }))
    throw new Refusal('too-often', 429);
}

/** Counts something rare in the transaction that does it, so that a failure isn't counted. */
export function countToday(db: Database, what: string, most: number): boolean {
  const day = Math.floor(now() / DAY);
  return countUp(db, `${what}:${day}`, { most, expires: (day + 2) * DAY });
}

/** For adding a sign-in or a passkey. */
export function countAddition(db: Database, account: string): void {
  if (!countToday(db, `add:${account}`, MOST.additionsPerDay)) throw new Refusal('too-many', 429);
}
