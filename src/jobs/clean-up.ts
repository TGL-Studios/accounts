import { LASTS, now } from '../settings';

const MOST_ROWS = 500;

export async function cleanUp({ DB }: Env): Promise<void> {
  const time = now();
  const deleteExpired = (table: string, key: string, column: string, before = time): D1PreparedStatement =>
    DB.prepare(
      `DELETE FROM ${table} WHERE ${key} IN (SELECT ${key} FROM ${table} WHERE ${column} <= ? LIMIT ${MOST_ROWS})`,
    ).bind(before);
  await DB.batch([
    deleteExpired('sessions', 'hash', 'expires'),
    deleteExpired('codes', 'hash', 'expires'),
    deleteExpired('spent', 'hash', 'expires'),
    deleteExpired('barred', 'hash', 'until'),
    deleteExpired('counters', 'key', 'expires'),
    deleteExpired('names', 'key', 'held_until'),
    deleteExpired('changes', 'seq', 'at', time - LASTS.change),
  ]);
}
