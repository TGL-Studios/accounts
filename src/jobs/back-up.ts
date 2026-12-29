import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { execPath } from 'node:process';
import { backup } from 'node:sqlite';
import type { Database } from '../database';
import { HOUR } from '../settings';
import { encrypt } from './encrypt';

const ENDING = '.sqlite.gz.age';
const KEPT = 28;
/** A little less than six hours, so an hourly job that starts a moment early doesn't skip one. */
const APART = 6 * HOUR - 300;

export type Backups = {
  /** The folder with the database, for the copy that exists while a backup is made. */
  data: string;
  folder: string;
  /** The public half of the key pair. The other half is never on this machine. */
  recipient: string;
  /** The program from check-copy.ts. */
  checker: string;
};

const nameFor = (time: Date): string =>
  `${time.toISOString().slice(0, 19).replaceAll(/[-:]/gu, '')}Z${ENDING}`;

export const timeOf = (name: string): Date =>
  new Date(name.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z.*$/u, '$1-$2-$3T$4:$5:$6Z'));

/** The oldest first. */
export const listBackups = async (folder: string): Promise<string[]> =>
  (await readdir(folder)).filter((name) => name.endsWith(ENDING)).toSorted();

export async function backUp(db: Database, { data, folder, recipient, checker }: Backups): Promise<void> {
  const newest = (await listBackups(folder)).at(-1);
  if (newest !== undefined && Date.now() - timeOf(newest).getTime() < APART * 1000) return;
  const copy = join(data, 'copy.sqlite');
  const unfinished = join(folder, 'unfinished');
  try {
    await rm(copy, { force: true });
    await backup(db.connection, copy);
    await checkCopy(copy, checker);
    await encrypt(copy, unfinished, recipient);
    await rename(unfinished, join(folder, nameFor(new Date())));
  } finally {
    await rm(copy, { force: true });
  }
  const old = (await listBackups(folder)).slice(0, -KEPT);
  await Promise.all(old.map((name) => rm(join(folder, name))));
}

async function checkCopy(copy: string, checker: string): Promise<void> {
  const check = spawn(execPath, [checker, copy], { stdio: 'ignore' });
  await once(check, 'close');
  if (check.exitCode !== 0) throw new Error('The copy of the database is damaged.');
}
