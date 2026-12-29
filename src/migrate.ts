import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from './database';

/** Runs the files that this database hasn't seen yet, in the order of their numbers. */
export function migrate(db: Database, folder: string): void {
  db.connection.exec('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY) STRICT, WITHOUT ROWID');
  const done = new Set(db.all<{ name: string }>('SELECT name FROM migrations').map(({ name }) => name));
  const files = readdirSync(folder).filter((name) => name.endsWith('.sql') && !done.has(name));
  for (const name of files.toSorted((one, other) => one.localeCompare(other))) {
    db.transaction(() => {
      db.connection.exec(readFileSync(join(folder, name), 'utf8'));
      db.run('INSERT INTO migrations (name) VALUES (:name)', { name });
    });
  }
}
