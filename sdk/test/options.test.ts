import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { Cookie } from '../src/server/cookies.ts';
import { Accounts, type GameCallbacks, type Options } from '../src/server/index.ts';
import { Players } from '../src/server/players.ts';

const nothing = (): void => undefined;
const game: GameCallbacks = { merge: nothing, remove: nothing, disconnect: nothing };

const good = (): Options => ({
  client: { id: 'game', secret: 'x' },
  origin: 'https://game.example',
  returnPath: '/account/back/tgl',
  database: new DatabaseSync(':memory:'),
  game,
});

test.for<[string, Partial<Options>]>([
  ['origin', { origin: 'https://game.example/' }],
  ['origin', { origin: 'http://game.example' }],
  ['origin', { origin: 'game.example' }],
  ['service', { service: 'http://account.example' }],
  ['service', { service: 'http://localhost.evil.example' }],
  ['returnPath', { returnPath: '//evil.example' }],
  ['returnPath', { returnPath: '/account/in' }],
  ['basePath', { basePath: 'account' }],
  ['client.id', { client: { id: 'a;b', secret: 'x' } }],
  ['client.secret', { client: { id: 'game', secret: '' } }],
])('refuses a bad %s: %j', ([name, options]) => {
  expect(() => new Accounts({ ...good(), ...options })).toThrow(name);
});

test('works with a database that has other defaults, and finds its tables again', () => {
  const database = new DatabaseSync(':memory:', { readBigInts: true, allowBareNamedParameters: false });
  for (let start = 0; start < 2; start += 1) {
    expect(new Players(database, game, nothing).position).toEqual({ feed: '', after: 0 });
  }
});

test('protects its cookies on https', () => {
  const lines: string[] = [];
  const response = { appendHeader: (_name: string, line: string) => lines.push(line) };
  const cookie = new Cookie('game', { lasts: 60, isSecure: true });
  cookie.write(response as never, 'x');
  expect(lines).toEqual(['__Host-game=x; Path=/; Max-Age=60; HttpOnly; SameSite=Lax; Secure']);
  expect(cookie.read({ headers: { cookie: 'game=a; x__Host-game=b; __Host-game=c' } } as never)).toBe('c');
});

test('needs callbacks that are done when they return', () => {
  const work = async (): Promise<void> => {
    await Promise.resolve();
  };
  // @ts-expect-error An async function would run on after the transaction.
  const merge: GameCallbacks['merge'] = work;
  // @ts-expect-error The same.
  const arrive: GameCallbacks['arrive'] = work;
  expect([merge, arrive]).toHaveLength(2);
});
