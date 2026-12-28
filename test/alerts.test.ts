import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reportTrouble } from '../src/alerts/troubles';
import { checkUsage } from '../src/alerts/usage';
import worker from '../src/index';
import { route } from '../src/router';
import { DAY } from '../src/settings';
import { Visit } from '../src/http/visit';
import { later, ORIGIN, testEnv } from './support/environment';

const WEBHOOK = 'https://discord.com/api/webhooks/1/secret';
const limitOf = (success: boolean): RateLimit => ({ limit: () => Promise.resolve({ success }) });

let env: Env;
let posted: string[];
let used: { requests: number; rowsRead: number; rowsWritten: number } | undefined;
beforeEach(async () => {
  env = await testEnv({
    ALERT_WEBHOOK: WEBHOOK,
    USAGE_KEY: 'usage-key',
    CLOUDFLARE_ACCOUNT: 'our-account',
    LIMIT_1: limitOf(true),
  });
  posted = [];
  used = { requests: 0, rowsRead: 0, rowsWritten: 0 };
  vi.stubGlobal('fetch', async (address: string, init: RequestInit) => {
    const body = await new Response(init.body).json<{ content: string }>();
    if (address === WEBHOOK) {
      posted.push(body.content);
      return new Response(null, { status: 204 });
    }
    expect(address).toBe('https://api.cloudflare.com/client/v4/graphql');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer usage-key');
    if (used === undefined) return Response.json({ data: null, errors: [{ message: 'no' }] });
    const { requests, ...rows } = used;
    return Response.json({
      data: {
        viewer: {
          accounts: [
            {
              workersInvocationsAdaptive: [{ sum: { requests } }],
              d1AnalyticsAdaptiveGroups: [{ sum: rows }],
            },
          ],
        },
      },
    });
  });
});

describe('usage', () => {
  it('is posted once at 50% and once at 80%', async () => {
    used = { requests: 49_999, rowsRead: 0, rowsWritten: 0 };
    await checkUsage(env);
    expect(posted).toEqual([]);
    used = { requests: 50_000, rowsRead: 0, rowsWritten: 61_000 };
    await checkUsage(env);
    await checkUsage(env);
    used = { requests: 60_000, rowsRead: 0, rowsWritten: 85_000 };
    await checkUsage(env);
    await checkUsage(env);
    expect(posted).toEqual([
      "account.tglstudios.com: Used 50% of today's requests, 61% of today's rows written.",
      "account.tglstudios.com: Used 85% of today's rows written.",
    ]);
  });

  it('says when it was high on 3 days of a week', async () => {
    used = { requests: 55_000, rowsRead: 0, rowsWritten: 90_000 };
    for (const days of [0, 1, 1]) {
      later(days * DAY);
      await checkUsage(env);
    }
    expect(posted.map((text) => text.includes('3 of the last 7 days'))).toEqual([false, false, true]);
    later(7 * DAY);
    await checkUsage(env);
    expect(posted.at(-1)).not.toContain('of the last');
  });

  it('is not asked for without a key', async () => {
    used = { requests: 99_000, rowsRead: 0, rowsWritten: 0 };
    await checkUsage({ ...env, USAGE_KEY: '' });
    expect(posted).toEqual([]);
  });
});

describe('troubles', () => {
  it('are counted while a message has to wait', async () => {
    const waiting = { ...env, LIMIT_1: limitOf(false) };
    await reportTrouble(waiting, 'unavailable');
    await reportTrouble(waiting, 'unavailable');
    await reportTrouble(waiting, 'provider steam');
    expect(posted).toEqual([]);
    await reportTrouble(env, 'unavailable');
    expect(posted).toEqual(['account.tglstudios.com: unavailable (at least 3), provider steam (at least 1)']);
  });

  it('come from a broken database, not from a mistake by a player', async () => {
    const ask = async (path: string, more: Partial<Env> = {}): Promise<string[]> => {
      const reported: string[] = [];
      await route(new Visit(new Request(ORIGIN + path), { ...env, ...more }), (kind) => {
        reported.push(kind);
      });
      return reported;
    };
    vi.spyOn(console, 'error').mockReturnValue();
    const DB = { prepare: () => ({ run: () => Promise.reject(new Error('D1_ERROR: down')) }) };
    expect(await ask('/account/health', { DB: DB as unknown as D1Database })).toEqual(['unavailable']);
    expect(await ask('/account/nowhere')).toEqual([]);
    expect(await ask('/account/me')).toEqual([]);
  });

  it('in one hourly job do not stop the others', async () => {
    vi.spyOn(console, 'error').mockReturnValue();
    used = undefined;
    const old = { key: 'old', count: 1, expires: 1 };
    await env.DB.prepare('INSERT INTO counters (key, count, expires) VALUES (?, ?, ?)')
      .bind(old.key, old.count, old.expires)
      .run();
    const run = (hour: number): Promise<void> =>
      worker.scheduled(
        { scheduledTime: Date.UTC(2026, 0, 1, hour), cron: '0 * * * *', noRetry: () => {} },
        env,
      );
    const left = (): Promise<unknown> => env.DB.prepare("SELECT key FROM counters WHERE key = 'old'").first();
    const failed = 'account.tglstudios.com: job checkUsage (at least 1)';
    await run(3);
    expect(await left()).not.toBeNull();
    await run(4);
    expect(await left()).toBeNull();
    expect(posted).toEqual([failed, failed]);
  });

  it('never stop anything when Discord is down', async () => {
    vi.spyOn(console, 'warn').mockReturnValue();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('down')));
    await expect(reportTrouble(env, 'unavailable')).resolves.toBeUndefined();
  });
});
