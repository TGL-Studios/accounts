import type { DatabaseSync, SQLInputValue, StatementSync } from 'node:sqlite';

type Values = Readonly<Record<string, SQLInputValue>>;

/** `after` is how far the game has read the list of changes. A move is a merge, or a deletion if it leads nowhere. */
const TABLES = `
  CREATE TABLE IF NOT EXISTS tgl_accounts (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    seen INTEGER NOT NULL,
    is_banned INTEGER NOT NULL DEFAULT 0,
    ban_until INTEGER,
    ban_reason TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS tgl_sessions (
    hash TEXT PRIMARY KEY,
    account TEXT NOT NULL,
    began INTEGER NOT NULL,
    until INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS tgl_sessions_account ON tgl_sessions (account);
  CREATE TABLE IF NOT EXISTS tgl_moves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account TEXT NOT NULL,
    into_account TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS tgl_feed (
    one INTEGER PRIMARY KEY CHECK (one = 1),
    feed TEXT NOT NULL,
    after INTEGER NOT NULL
  ) STRICT;
  INSERT OR IGNORE INTO tgl_feed (one, feed, after) VALUES (1, '', 0);
`;

/** Our tables in the game's database. */
export class Tables {
  readonly #database: DatabaseSync;
  readonly #statements = new Map<string, StatementSync>();

  constructor(database: DatabaseSync) {
    this.#database = database;
    database.exec(TABLES);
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

  run(sql: string, values: Values = {}): void {
    this.#prepare(sql).run(values);
  }

  /** Does all of the work or none of it. The work can't wait for anything, so nothing else gets into the transaction. */
  transaction<Result>(work: () => Result): Result {
    this.#database.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.#database.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.#database.isTransaction) this.#database.exec('ROLLBACK');
      throw error;
    }
  }

  #prepare(sql: string): StatementSync {
    const known = this.#statements.get(sql);
    if (known !== undefined) return known;
    const statement = this.#database.prepare(sql);
    // The game may have opened its database with other defaults.
    statement.setAllowBareNamedParameters(true);
    statement.setReadBigInts(false);
    this.#statements.set(sql, statement);
    return statement;
  }
}
