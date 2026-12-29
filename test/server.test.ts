import type { Server } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Door } from '../src/http/door';
import { createListener } from '../src/http/listener';
import { SERVER_OPTIONS } from '../src/service';
import { MOST_WAITING, MOST_UPLOADS } from '../src/settings';
import { ORIGIN, testEnv } from './support/environment';
import { startServer, type RunningServer } from './support/server';

function watch(): { reported: string[]; report: (trouble: string) => void } {
  const reported: string[] = [];
  return { reported, report: (trouble) => void reported.push(trouble) };
}

class Attack {
  readonly answers: string[] = [];
  readonly #port: number;
  #sockets: Socket[] = [];
  #arrived = 0;

  constructor(server: Server) {
    ({ port: this.#port } = server.address() as AddressInfo);
    server.on('request', () => {
      this.#arrived += 1;
    });
  }

  async begin(count: number, ipOf: (i: number) => string, path = '/account/start'): Promise<void> {
    const expected = this.#arrived + count;
    for (let i = 0; i < count; i++) {
      const socket = connect(this.#port, '127.0.0.1');
      this.#sockets.push(socket);
      socket.on('data', (data) => {
        this.answers.push(data.toString().slice(9, 12));
      });
      socket.write(
        `POST ${path} HTTP/1.1\r\nHost: x\r\ncf-connecting-ip: ${ipOf(i)}\r\nContent-Length: 100\r\n\r\nx`,
      );
    }
    await vi.waitFor(() => {
      expect(this.#arrived).toBe(expected);
    });
  }

  end(): void {
    for (const socket of this.#sockets) socket.destroy();
    this.#sockets = [];
  }
}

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

  it('refuses whatever did not come through Cloudflare', async () => {
    const { port } = running.server.address() as AddressInfo;
    expect((await fetch(`http://127.0.0.1:${String(port)}/account/health`)).status).toBe(400);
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
    const one = new Door(watch().report);
    const refused = Array.from({ length: 6500 }, (_, i) =>
      one.isTooMuch(`2001:db8:1:${i.toString(16)}::1`),
    ).filter(Boolean);
    expect(refused).toHaveLength(500);
    expect(one.isTooMuch('2001:db8:2::1')).toBe(false);
  });

  it('lets only so many in at once, and tells us', () => {
    const { report, reported } = watch();
    const one = new Door(report);
    for (let i = 0; i < MOST_WAITING; i++) expect(one.enter()).toBe(true);
    expect(one.enter()).toBe(false);
    expect(reported).toEqual(['too busy, some players were turned away']);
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
    const { report, reported } = watch();
    const failing = new Door(report);
    const leave = vi.spyOn(failing, 'leave');
    const log = vi.spyOn(console, 'error').mockReturnValue();
    const listener = createListener({
      origin: ORIGIN,
      door: failing,
      answer: () => Promise.reject(new Error('broken')),
      report,
    });
    running.server.removeAllListeners('request');
    running.server.on('request', (incoming, outgoing) => {
      listener(incoming, outgoing);
    });
    await expect(send('/')).rejects.toThrow();
    expect(leave).toHaveBeenCalledTimes(1);
    expect(reported).toEqual(['unavailable']);
    expect(log).toHaveBeenCalledOnce();
  });

  it('keeps nobody out because of requests that never end', async () => {
    const attack = new Attack(running.server);
    await attack.begin(80, () => '203.0.113.9');
    await vi.waitFor(() => {
      expect(attack.answers).toEqual(Array.from({ length: 80 - MOST_UPLOADS }, () => '429'));
    });
    await attack.begin(1, () => '203.0.113.9', '/account/token');
    await vi.waitFor(() => {
      expect(attack.answers).toHaveLength(81 - MOST_UPLOADS);
    });
    attack.end();
    const upload = { method: 'POST', ip: '203.0.113.9' };
    await vi.waitFor(async () => {
      expect((await send('/account/signout', upload)).status).toBe(403);
    });
    for (let i = 0; i <= MOST_UPLOADS; i++) expect((await send('/account/signout', upload)).status).toBe(403);

    for (let wave = 0; wave * 40 < MOST_WAITING + 20; wave++)
      await attack.begin(40, (i) => `198.51.${String(wave)}.${String(i)}`);
    expect((await send('/')).status).toBe(200);
    expect(attack.answers).toHaveLength(81 - MOST_UPLOADS);
    attack.end();
  });

  it('ends slow requests, and keeps the connections of the tunnel', () => {
    expect(running.server).toMatchObject({ requestTimeout: 10_000, headersTimeout: 10_000 });
    expect(SERVER_OPTIONS.connectionsCheckingInterval).toBe(1000);
    expect(running.server.keepAliveTimeout).toBeGreaterThan(90_000);
  });
});
