import type { Refusal } from './http/refusal';

/** Conditions on an account. Both need the current time as ?2. */
export const IS_NOT_BANNED = '(ban_until IS NULL OR ban_until <= ?2)';
export const IS_ACTIVE = `delete_at IS NULL AND ${IS_NOT_BANNED}`;

/**
 * Runs all statements or none. A statement whose condition no longer holds writes NULL into a column that forbids it,
 * which makes D1 undo the whole batch. The name of that column says what to tell the player.
 */
export async function batchOrRefuse(
  db: D1Database,
  statements: D1PreparedStatement[],
  refusals: Readonly<Record<string, Refusal>>,
): Promise<void> {
  try {
    await db.batch(statements);
  } catch (error) {
    const refusal = Object.entries(refusals).find(([column]) => String(error).includes(column))?.[1];
    throw refusal ?? error;
  }
}

export async function readAll<Rows extends readonly unknown[]>(
  db: D1Database,
  ...statements: { [Index in keyof Rows]: D1PreparedStatement }
): Promise<{ [Index in keyof Rows]: Rows[Index][] }> {
  const answers = await db.batch([...statements]);
  // D1 types all answers of a batch alike, although each statement has its own columns.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return answers.map(({ results }) => results) as { [Index in keyof Rows]: Rows[Index][] };
}
