import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

type Values = Readonly<Record<string, SQLInputValue>>;

/** Conditions on an account. Both need the current time as :now. */
export const IS_NOT_BANNED = '(ban_until IS NULL OR ban_until <= :now)';
export const IS_ACTIVE = `delete_at IS NULL AND ${IS_NOT_BANNED}`;

export class Database {
  readonly connection: DatabaseSync;
  readonly #statements = new Map<string, StatementSync>();

  constructor(path: string) {
    // The admin commands write from a process of their own, so either side may have to wait for the other.
    this.connection = new DatabaseSync(path, { timeout: 5000 });
    this.connection.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA foreign_keys = ON;
      PRAGMA secure_delete = ON;`);
  }

  // oxlint-disable-next-line typescript/no-unnecessary-type-parameters
  get<Row>(sql: string, values: Values = {}): Row | undefined {
    // SQLite can't know our types, so each caller names the columns it asks for.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return this.#prepare(sql).get(values) as Row | undefined;
  }

  all<Row>(sql: string, values: Values = {}): Row[] {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return this.#prepare(sql).all(values) as Row[];
  }

  /** Returns how many rows it changed. */
  run(sql: string, values: Values = {}): number {
    return Number(this.#prepare(sql).run(values).changes);
  }

  /** Does all of the work or none of it. Inside another transaction, it becomes a part of that one. */
  transaction<Result>(work: () => Result): Result {
    if (this.connection.isTransaction) return work();
    this.connection.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      // Other requests would write into this transaction while the work waits.
      if (result instanceof Promise) throw new TypeError('A transaction must not wait for anything.');
      this.connection.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.connection.isTransaction) this.connection.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.connection.close();
  }

  #prepare(sql: string): StatementSync {
    const known = this.#statements.get(sql);
    if (known !== undefined) return known;
    const statement = this.connection.prepare(sql);
    this.#statements.set(sql, statement);
    return statement;
  }
}
