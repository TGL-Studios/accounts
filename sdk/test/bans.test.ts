import { connect } from 'node:net';
import { expect, test, vi } from 'vitest';
import { Browser } from './support/browser.ts';
import { startGame } from './support/game.ts';

const seconds = (): number => Math.floor(Date.now() / 1000);

test('bans a player who is playing, on every path', async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  const until = seconds() + 86_400;
  game.service.ban('Ada', { until, reason: 'Cheating' });
  await game.readChanges();

  const banned = { canSignIn: true, state: 'banned', username: 'Ada', until, reason: 'Cheating' };
  expect(game.disconnected).toEqual([game.service.idOf('Ada')]);
  expect(await game.view(browser)).toEqual(banned);
  const refused = await browser.open(`${game.origin}/anything`);
  expect(refused.status).toBe(403);
  expect(await refused.json()).toEqual(banned);
});

test('answers a banned player without the service', async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  game.service.ban('Ada');
  await game.readChanges();
  const before = game.service.requests.length;
  for (let count = 0; count < 20; count += 1) {
    expect(await browser.next(`${game.origin}/account/in?to=/city`)).toBe(`${game.origin}/city`);
    await game.view(browser);
    await browser.open(`${game.origin}/anything`);
  }
  expect(game.service.requests).toHaveLength(before);
});

test('knows a banned player who opens a WebSocket as nobody', async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  const seen: unknown[] = [];
  const { promise: port, resolve } = Promise.withResolvers<number>();
  const { createServer } = await import('node:http');
  const server = createServer().on('upgrade', (request, socket) => {
    seen.push(game.accounts.player(request));
    socket.end();
  });
  server.listen(0, 'localhost', () => {
    const address = server.address();
    resolve(typeof address === 'object' && address !== null ? address.port : 0);
  });
  const upgrade = async (): Promise<void> => {
    const [[name = '', value = ''] = []] = browser.cookies;
    const socket = connect(await port, 'localhost');
    const { promise, resolve: done } = Promise.withResolvers<undefined>();
    socket.on('close', () => done(undefined));
    socket.write(
      `GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nCookie: ${name}=${value}\r\n\r\n`,
    );
    socket.resume();
    await promise;
  };
  await upgrade();
  game.service.ban('Ada');
  await game.readChanges();
  await upgrade();
  server.close();
  expect(seen).toEqual([{ id: game.service.idOf('Ada'), username: 'Ada' }, undefined]);
});

test('lets the player go on when the ban has run out or is lifted', async () => {
  const game = await startGame();
  const [ada, bea] = [await game.signIn('Ada'), await game.signIn('Bea')];
  const until = seconds() + 60;
  game.service.ban('Ada', { until });
  game.service.ban('Bea');
  await game.readChanges();
  expect(await game.view(ada)).toMatchObject({ state: 'banned', until, reason: null });
  expect(await game.view(bea)).toMatchObject({ state: 'banned', until: null });

  game.service.unban('Bea');
  await game.readChanges();
  expect(await game.view(bea)).toMatchObject({ state: 'signed-in' });
  vi.useFakeTimers({ toFake: ['Date'], now: until * 1000 });
  try {
    expect(await game.view(ada)).toMatchObject({ state: 'signed-in' });
  } finally {
    vi.useRealTimers();
  }
});

test('does not extend the session of a banned player', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const game = await startGame();
    const browser = await game.signIn('Ada');
    game.service.ban('Ada');
    await game.readChanges();
    vi.advanceTimersByTime(80 * 86_400_000);
    expect((await browser.open(`${game.origin}/account`)).headers.has('Set-Cookie')).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

test('a banned player can sign out, and then the service keeps them out', async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  game.service.ban('Ada');
  await game.readChanges();
  expect(await game.signOut(browser)).toBe(204);
  expect(await game.view(browser)).toMatchObject({ state: 'signed-out' });
  const page = await browser.next(`${game.origin}/account/in`);
  expect((await browser.open(page)).status).toBe(403);
});

test('hears of a ban with the next sign-in of anyone', async () => {
  const game = await startGame();
  const ada = await game.signIn('Ada');
  game.service.ban('Ada');
  await game.signIn('Bea');
  expect(await game.view(ada)).toMatchObject({ state: 'banned' });
  expect(game.disconnected).toEqual([game.service.idOf('Ada')]);
});

test('a sign-in that works lifts a ban that the service no longer has', async () => {
  const game = await startGame();
  await game.signIn('Ada');
  const copy = game.service.backUp();
  game.service.ban('Ada');
  await game.readChanges();
  game.service.restore(copy);
  expect(await game.view(await game.signIn('Ada', new Browser()))).toMatchObject({ state: 'signed-in' });
});
