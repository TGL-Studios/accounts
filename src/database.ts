import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

type Values = Readonly<Record<string, SQLInputValue>>;

export const IS_NOT_BANNED = '(ban_until IS NULL OR ban_until <= :now)';
export const IS_ACTIVE = `delete_at IS NULL AND ${IS_NOT_BANNED}`;

export class Database {
  readonly connection: DatabaseSync;
  readonly #statements = new Map<string, StatementSync>();

  constructor(path: string) {
    this.connection = new DatabaseSync(path, { timeout: 5000 });
    this.connection.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA foreign_keys = ON;
      PRAGMA secure_delete = ON;`);
  }

  // oxlint-disable-next-line typescript/no-unnecessary-type-parameters
  get<Row>(sql: string, values: Values = {}): Row | undefined {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SQLite can't know the types of our columns.
    return this.#prepare(sql).get(values) as Row | undefined;
  }

  // oxlint-disable-next-line typescript/no-unnecessary-type-parameters
  one<Row>(sql: string, values: Values = {}): Row {
    const row = this.get<Row>(sql, values);
    if (row === undefined) throw new Error(`This must always find a row: ${sql}`);
    return row;
  }

  all<Row>(sql: string, values: Values = {}): Row[] {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return this.#prepare(sql).all(values) as Row[];
  }

  run(sql: string, values: Values = {}): number {
    return Number(this.#prepare(sql).run(values).changes);
  }

  transaction<Result>(work: () => Result): Result {
    if (this.connection.isTransaction) return work();
    this.connection.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      if (result instanceof Promise) throw new TypeError('A transaction must not wait for anything.');
      this.connection.exec('COMMIT');
      return result;
    } catch (error) {
      // SQLite has already ended it after some errors, such as a full disk.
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
