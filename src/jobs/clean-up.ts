import { setImmediate } from 'node:timers/promises';
import type { Env } from '../env';
import { LASTS, now } from '../settings';

const MOST_ROWS = 5000;

const EXPIRED = [
  { table: 'sessions', key: 'hash', column: 'expires' },
  { table: 'codes', key: 'hash', column: 'expires' },
  { table: 'spent', key: 'hash', column: 'expires' },
  { table: 'barred', key: 'hash', column: 'until' },
  { table: 'counters', key: 'key', column: 'expires' },
  { table: 'names', key: 'key', column: 'held_until' },
  { table: 'changes', key: 'seq', column: 'at', kept: LASTS.change },
] as const;

/** In small batches with a pause after each, because nobody else is served while one runs. */
export async function cleanUp({ db }: Pick<Env, 'db'>): Promise<void> {
  for (const { table, key, column, ...rest } of EXPIRED) {
    const kept = 'kept' in rest ? rest.kept : 0;
    db.run(
      `DELETE FROM ${table} WHERE ${key} IN (SELECT ${key} FROM ${table} WHERE ${column} <= :before LIMIT :most)`,
      { before: now() - kept, most: MOST_ROWS },
    );
    // oxlint-disable-next-line no-await-in-loop
    await setImmediate();
  }
}
