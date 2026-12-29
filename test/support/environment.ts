import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';
import { Database } from '../../src/database';
import type { Env } from '../../src/env';
import { migrate } from '../../src/migrate';
import { random, sha256 } from '../../src/security/hashing';
import { Limits } from '../../src/security/limits';
import { LOCAL_CONFIG } from '../../stand-in/config';

export const ORIGIN = 'https://account.tglstudios.com';
export const GAME_BACK = 'https://cities.tglstudios.com/account/back/tgl';
export const BETA_BACK = 'https://cities.tglstudios.com/account/back/tgl-beta';
export const SECRETS = { cities: random(32), 'cities-beta': random(32) };

/** A service with a new, empty database. */
export function testEnv({ db = new Database(':memory:'), ...more }: Partial<Env> = {}): Env {
  migrate(db, 'migrations');
  return {
    ...LOCAL_CONFIG,
    origin: ORIGIN,
    turnstile: { key: 'turnstile-key', secret: 'turnstile-secret' },
    localGame: '',
    clientHashes: {
      cities: sha256(SECRETS.cities),
      'cities-beta': sha256(SECRETS['cities-beta']),
    },
    db,
    limits: new Limits(),
    ...more,
  };
}

export const newFolder = (): string => mkdtempSync(join(tmpdir(), 'accounts-'));

export const PEOPLE = {
  discord: '123456789012345678',
  steam: '76561198000000001',
  google: '108234567890123456789',
} as const;

export const count = ({ db }: Env, table: string, where = '1'): number =>
  db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)?.n ?? 0;

/** For what is counted by the day, so that no test runs into midnight. */
export function noon(): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date().setUTCHours(12, 0, 0, 0));
}

export function later(seconds: number): void {
  const time = Date.now() + seconds * 1000;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(time);
}

export const statuses = (replies: readonly { status: number }[]): number[] =>
  replies.map(({ status }) => status).toSorted((one, other) => one - other);

/** Everything works until it has to be stored. Returns what ends that. */
export function breakCommits({ db: { connection } }: Env): () => void {
  vi.spyOn(console, 'error').mockReturnValue();
  const exec = connection.exec.bind(connection);
  const broken = vi.spyOn(connection, 'exec').mockImplementation((sql) => {
    if (sql === 'COMMIT') throw new Error('The disk is full.');
    exec(sql);
  });
  return () => {
    broken.mockRestore();
  };
}
