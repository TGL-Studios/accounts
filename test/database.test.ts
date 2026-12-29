import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { Database } from '../src/database';
import type { Env } from '../src/env';
import { migrate } from '../src/migrate';
import { count, newFolder, testEnv } from './support/environment';

describe('a transaction', () => {
  let env: Env;
  beforeEach(() => {
    env = testEnv();
  });
  const add = (key: string): number =>
    env.db.run('INSERT INTO counters (key, count, expires) VALUES (:key, 1, 1)', { key });

  it('undoes everything when one step fails, also inside another one', () => {
    expect(() =>
      env.db.transaction(() => {
        add('a');
        env.db.transaction(() => add('b'));
        add('a');
      }),
    ).toThrow('UNIQUE');
    expect(count(env, 'counters')).toBe(0);
    env.db.transaction(() => add('a'));
    expect(count(env, 'counters')).toBe(1);
  });

  it('must not wait for anything', () => {
    expect(() => env.db.transaction(() => Promise.resolve(add('a')))).toThrow('must not wait');
    expect(count(env, 'counters')).toBe(0);
  });
});

describe('migrations', () => {
  it('run once, in order, and a broken one leaves nothing behind', () => {
    const folder = newFolder();
    const path = join(folder, 'accounts.sqlite');
    writeFileSync(join(folder, '0001_a.sql'), 'CREATE TABLE a (x INTEGER);');
    writeFileSync(join(folder, '0002_b.sql'), 'ALTER TABLE a ADD COLUMN y INTEGER;');
    const db = new Database(path);
    migrate(db, folder);
    migrate(db, folder);
    writeFileSync(join(folder, '0003_c.sql'), 'CREATE TABLE c (x INTEGER); SELECT broken;');
    expect(() => {
      migrate(db, folder);
    }).toThrow('broken');
    const tables = db.all<{ name: string }>(
      "SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name",
    );
    expect(tables.map(({ name }) => name)).toEqual(['a', 'migrations']);
    db.close();
  });
});
