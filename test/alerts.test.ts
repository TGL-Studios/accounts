import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Troubles } from '../src/alerts/troubles';
import { Database } from '../src/database';
import { Visit } from '../src/http/visit';
import { runJobs } from '../src/jobs/schedule';
import { route } from '../src/router';
import { ORIGIN, testEnv } from './support/environment';

const PLACE = { alertWebhook: 'https://discord.com/api/webhooks/1/secret', origin: ORIGIN };

let posted: string[];
beforeEach(() => {
  vi.useFakeTimers();
  posted = [];
  vi.stubGlobal('fetch', (address: string, init: { body: string }) => {
    expect(address).toBe(PLACE.alertWebhook);
    posted.push((JSON.parse(init.body) as { content: string }).content);
    return Promise.resolve(new Response(null, { status: 204 }));
  });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('troubles', () => {
  it('are posted at once, and then together every ten minutes', async () => {
    const { report } = new Troubles(PLACE);
    report('unavailable');
    await vi.advanceTimersByTimeAsync(1);
    report('unavailable');
    report('unavailable');
    report('provider steam');
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(posted).toEqual(['account.tglstudios.com: unavailable']);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(posted[1]).toBe('account.tglstudios.com: unavailable (2 times), provider steam');
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(posted).toHaveLength(2);
  });

  it('come from a broken database, not from a mistake by a player', async () => {
    const env = testEnv();
    const ask = async (path: string, db = env.db): Promise<string[]> => {
      const reported: string[] = [];
      await route(new Visit(new Request(ORIGIN + path), { ...env, db }, '203.0.113.1'), (kind) => {
        reported.push(kind);
      });
      return reported;
    };
    const log = vi.spyOn(console, 'error').mockReturnValue();
    expect(await ask('/account/health', new Database(':memory:'))).toEqual(['unavailable']);
    expect(log).toHaveBeenCalledOnce();
    expect(await ask('/account/nowhere')).toEqual([]);
    expect(await ask('/account/me')).toEqual([]);
  });

  it('in one job do not stop the others', async () => {
    vi.spyOn(console, 'error').mockReturnValue();
    const done: string[] = [];
    const reported: string[] = [];
    const jobs = {
      first: () => Promise.reject(new Error('down')),
      second: () => {
        throw new Error('down');
      },
      third: () => done.push('third'),
    };
    await runJobs(jobs, (kind) => {
      reported.push(kind);
    });
    expect([done, reported]).toEqual([['third'], ['job first', 'job second']]);
  });

  it('never stop anything when Discord is down', async () => {
    const warned = vi.spyOn(console, 'warn').mockReturnValue();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('down')));
    new Troubles(PLACE).report('unavailable');
    await vi.advanceTimersByTimeAsync(1);
    expect(warned).toHaveBeenCalledOnce();
  });
});
