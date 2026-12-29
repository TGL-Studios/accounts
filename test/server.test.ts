import { connect, type AddressInfo, type Socket } from 'node:net';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Door } from '../src/http/door';
import { createListener } from '../src/http/listener';
import { SERVER_OPTIONS } from '../src/service';
import { MOST_AT_ONCE, MOST_UPLOADS } from '../src/settings';
import { ORIGIN, testEnv } from './support/environment';
import { startServer, type RunningServer } from './support/server';

let running: RunningServer;
let send: RunningServer['send'];
beforeEach(async () => {
  running = await startServer(testEnv());
  ({ send } = running);
});

describe('files', () => {
  it('come with the headers that protect them, and only pages are checked again each time', async () => {
    const page = await send('/');
    expect(page).toMatchObject({ status: 200, body: '<p>home</p>\n' });
    expect(page.headers).toMatchObject({
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-cache',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    });
    expect(page.headers['content-security-policy']).not.toContain('challenges.cloudflare.com');
    expect((await send('/username')).headers['content-security-policy']).toContain(
      'challenges.cloudflare.com',
    );
    const version = String((await send('/site.css')).headers['etag']).replaceAll('"', '');
    const lifetimeWith = async (query: string): Promise<unknown> =>
      (await send(`/site.css${query}`)).headers['cache-control'];
    expect(await lifetimeWith(`?v=${version}`)).toContain('immutable');
    expect(await lifetimeWith('')).toBe('public, max-age=3600');
    // Nobody can prepare Cloudflare's cache for the next version.
    expect(await lifetimeWith('?v=000000000000')).toBe('no-store');
    const known = await send('/', { headers: { 'if-none-match': String(page.headers['etag']) } });
    expect([known.status, known.body]).toEqual([304, '']);
    expect(await send('/', { method: 'HEAD' })).toMatchObject({ status: 200, body: '' });
  });

  it.each(['/../package.json', '/%2e%2e/package.json', '/index.html', '/username.html', '//evil.example/'])(
    'are never found at %s',
    async (path) => {
      expect((await send(path)).status).toBe(404);
    },
  );
});

describe('the listener', () => {
  it('refuses other methods, whole addresses, and long bodies', async () => {
    expect((await send('/account/me', { method: 'DELETE' })).status).toBe(400);
    expect((await send('http://evil.example/account/me')).status).toBe(400);
    const headers = { origin: ORIGIN, 'content-type': 'application/json' };
    const post = (body: string): ReturnType<typeof send> =>
      send('/account/signout', { method: 'POST', body, headers });
    expect((await post('{}')).status).toBe(200);
    const long = await post(`{"x":"${'x'.repeat(16_384)}"}`);
    expect([long.status, long.headers['connection']]).toEqual([413, 'close']);
  });

  it('passes on several cookies', async () => {
    const answer = await send('/account/signout', {
      method: 'POST',
      body: '{}',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
    });
    expect(answer.headers['set-cookie']).toHaveLength(5);
  });
});

describe('the door', () => {
  const door = (): Door =>
    new Door((trouble) => {
      running.reported.push(trouble);
    });
  it('turns away one address that asks too often, and nobody else', async () => {
    for (let i = 0; i < 600; i++) expect((await send('/site.css')).status).toBe(200);
    const refused = await send('/');
    expect([refused.status, refused.headers['retry-after'], refused.body]).toEqual([
      429,
      '60',
      '{"error":"too-many"}',
    ]);
    expect((await send('/', { ip: '203.0.113.2' })).status).toBe(200);
  });

  it('counts an attacker who changes between addresses of one IPv6 block', () => {
    const one = door();
    const refused = Array.from({ length: 6500 }, (_, i) =>
      one.isTooMuch(`2001:db8:1:${i.toString(16)}::1`),
    ).filter(Boolean);
    expect(refused).toHaveLength(500);
    expect(one.isTooMuch('2001:db8:2::1')).toBe(false);
  });

  it('lets only so many in at once, and tells us', () => {
    const one = door();
    for (let i = 0; i < MOST_AT_ONCE; i++) expect(one.enter()).toBe(true);
    expect(one.enter()).toBe(false);
    expect(running.reported).toEqual(['too busy, some players were turned away']);
    one.leave();
    expect(one.enter()).toBe(true);
  });

  it('never stops the server of a game', async () => {
    for (let i = 0; i < 601; i++) await send('/site.css');
    expect((await send('/')).status).toBe(429);
    expect((await send('/account/changes')).status).toBe(401);
  });

  it('stops somebody who guesses the secret of a game', async () => {
    const tries = await Promise.all(Array.from({ length: 61 }, () => send('/account/changes')));
    expect(tries.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([
      ...Array.from({ length: 60 }, () => 401),
      429,
    ]);
  });

  it('gives every place back, also after a failure and when a visitor leaves early', async () => {
    const failing = new Door(() => undefined);
    const leave = vi.spyOn(failing, 'leave');
    const listener = createListener(ORIGIN, failing, () => Promise.reject(new Error('broken')));
    running.server.removeAllListeners('request');
    running.server.on('request', (incoming, outgoing) => {
      listener(incoming, outgoing);
    });
    await expect(send('/')).rejects.toThrow();
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('keeps nobody out because of requests that never end', async () => {
    const { port } = running.server.address() as AddressInfo;
    const sockets: Socket[] = [];
    const begin = (ip: string, path = '/account/start'): Promise<string> =>
      new Promise((resolve) => {
        const socket = connect(port, '127.0.0.1');
        sockets.push(socket);
        socket.write(
          `POST ${path} HTTP/1.1\r\nHost: x\r\ncf-connecting-ip: ${ip}\r\nContent-Length: 100\r\n\r\nx`,
        );
        const isHeld = setTimeout(() => resolve('held'), 150);
        socket.once('data', (data) => {
          clearTimeout(isHeld);
          resolve(data.toString().slice(9, 12));
        });
      });
    const answers = await Promise.all(Array.from({ length: 80 }, () => begin('203.0.113.9')));
    expect(answers.filter((answer) => answer === 'held')).toHaveLength(MOST_UPLOADS);
    expect(answers.filter((answer) => answer === '429')).toHaveLength(80 - MOST_UPLOADS);
    expect(await begin('203.0.113.9', '/account/token')).toBe('429');
    for (const socket of sockets) socket.destroy();
    // Each of them gives its place back, whether it was whole or not.
    await vi.waitFor(async () => {
      expect(await begin('203.0.113.9')).toBe('held');
    });
    for (let i = 0; i <= MOST_UPLOADS; i++)
      expect((await send('/account/signout', { method: 'POST', ip: '203.0.113.8' })).status).toBe(403);
    // In waves, because the system only lets so many wait to be connected.
    for (let wave = 0; wave * 60 < MOST_AT_ONCE + 20; wave++) {
      const others = await Promise.all(
        Array.from({ length: 60 }, (_, i) => begin(`198.51.${String(wave)}.${String(i)}`)),
      );
      expect(new Set(others)).toEqual(new Set(['held']));
    }
    expect((await send('/')).status).toBe(200);
  });

  it('ends slow requests, and keeps the connections of the tunnel', () => {
    expect(running.server).toMatchObject({ requestTimeout: 10_000, headersTimeout: 10_000 });
    expect(SERVER_OPTIONS.connectionsCheckingInterval).toBe(1000);
    expect(running.server.keepAliveTimeout).toBeGreaterThan(90_000);
  });
});
