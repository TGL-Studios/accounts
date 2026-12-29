import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/database';
import { backUp, timeOf } from '../src/jobs/back-up';
import { Browser } from './support/browser';
import { later, newFolder, testEnv } from './support/environment';
import { World } from './support/world';

const checker = 'src/jobs/check-copy.ts';

describe('backups', () => {
  it('open only with the private key, and hold everything', async () => {
    const data = newFolder();
    const folder = newFolder();
    const keyFile = join(newFolder(), 'key.txt');
    execFileSync('age-keygen', ['-o', keyFile], { stdio: 'ignore' });
    const recipient = execFileSync('age-keygen', ['-y', keyFile]).toString().trim();
    const backups = { data, folder, recipient, checker };
    const db = new Database(join(data, 'accounts.sqlite'));
    const env = testEnv({ db, backupFolder: folder, backupToken: 'backup-token' });
    const bob = new Browser(new World(), env);
    await bob.signUp('Bob');

    await backUp(db, backups);
    await backUp(db, backups);
    const [name = '', ...more] = readdirSync(folder);
    expect(more).toEqual([]);
    expect(Math.abs(Date.now() - timeOf(name).getTime())).toBeLessThan(5000);
    expect(readdirSync(data).filter((file) => file.startsWith('copy'))).toEqual([]);

    const input = readFileSync(join(folder, name));
    const open = (key: string): Buffer =>
      execFileSync('age', ['-d', '-i', key], { input, stdio: ['pipe', 'pipe', 'pipe'] });
    const otherKeyFile = join(newFolder(), 'key.txt');
    execFileSync('age-keygen', ['-o', otherKeyFile], { stdio: 'ignore' });
    expect(() => open(otherKeyFile)).toThrow('no identity matched');
    const restored = join(newFolder(), 'restored.sqlite');
    writeFileSync(restored, gunzipSync(open(keyFile)));
    expect(new DatabaseSync(restored).prepare('SELECT username FROM accounts').all()).toMatchObject([
      { username: 'Bob' },
    ]);

    for (let day = 1; day < 30; day++) {
      const old = `202001${String(day).padStart(2, '0')}T000000Z.sqlite.gz.age`;
      writeFileSync(join(folder, old), '');
    }
    later(6 * 3600);
    await backUp(db, backups);
    const kept = readdirSync(folder);
    expect(kept).toHaveLength(28);
    expect(kept).toContain(name);
    expect(kept).not.toContain('20200103T000000Z.sqlite.gz.age');
  });

  it('that fail leave nothing unencrypted behind', async () => {
    const data = newFolder();
    const folder = newFolder();
    const db = new Database(join(data, 'accounts.sqlite'));
    await expect(backUp(db, { data, folder, recipient: 'nonsense', checker })).rejects.toThrow();
    expect(readdirSync(data).filter((file) => file.startsWith('copy'))).toEqual([]);
    expect(readdirSync(folder).filter((file) => file.endsWith('.age'))).toEqual([]);
  });

  it('that are damaged are not kept', async () => {
    const data = newFolder();
    const folder = newFolder();
    const db = new Database(join(data, 'accounts.sqlite'));
    const damaged = { data, folder, recipient: 'unused', checker: 'test/files/no-such-program.js' };
    await expect(backUp(db, damaged)).rejects.toThrow('damaged');
    expect([readdirSync(folder), existsSync(join(data, 'copy.sqlite'))]).toEqual([[], false]);
  });
});
