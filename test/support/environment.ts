import { env } from 'cloudflare:workers';
import { vi } from 'vitest';
import { random, sha256 } from '../../src/security/hashing';

export const ORIGIN = 'https://account.tglstudios.com';
export const GAME_BACK = 'https://cities.tglstudios.com/account/back/tgl';
export const BETA_BACK = 'https://cities.tglstudios.com/account/back/tgl-beta';
export const SECRETS = { vibetropolis: random(32), 'vibetropolis-beta': random(32) };

export const testEnv = async (more: Partial<Env> = {}): Promise<Env> => ({
  ...env,
  CLIENT_VIBETROPOLIS: await sha256(SECRETS.vibetropolis),
  CLIENT_VIBETROPOLIS_BETA: await sha256(SECRETS['vibetropolis-beta']),
  ...more,
});

export const PEOPLE = {
  discord: '123456789012345678',
  steam: '76561198000000001',
  google: '108234567890123456789',
} as const;

export const count = async (table: string, where = '1'): Promise<number> =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).first<{ n: number }>())?.n ?? 0;

export function later(seconds: number): void {
  const time = Date.now() + seconds * 1000;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(time);
}

export const statuses = (replies: readonly { status: number }[]): number[] =>
  replies.map(({ status }) => status).toSorted((one, other) => one - other);
