import { expect, test, vi } from 'vitest';
import { Browser } from './support/browser.ts';
import { startGame } from './support/game.ts';

const DAY = 86_400_000;

test('signs a player in and back out', async () => {
  const game = await startGame();
  const browser = new Browser();
  expect(await game.view(browser)).toEqual({ canSignIn: true, state: 'signed-out' });

  game.service.username = 'Ada';
  const back = await game.leave(browser, '/city?side=game&name=a+b#c%20d');
  expect(await browser.next(back)).toBe(`${game.origin}/city?side=game&name=a+b&signed=in#c%20d`);
  const id = game.service.idOf('Ada');
  expect(await game.view(browser)).toEqual({ canSignIn: true, state: 'signed-in', id, username: 'Ada' });
  expect(await (await browser.open(`${game.origin}/anything`)).text()).toBe(id);
  expect(game.points()).toEqual({ [id]: 1 });

  expect(await game.signOut(browser)).toBe(204);
  expect(browser.cookies.size).toBe(0);
  expect((await browser.open(`${game.origin}/anything`)).status).toBe(401);
});

test('only stores hashes of the session tokens', async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  const [token = ''] = browser.cookies.values();
  expect(token).toMatch(/^[\w-]{43}$/u);
  const rows = game.database.prepare('SELECT * FROM tgl_sessions').all();
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows)).not.toContain(token);
});

test('sends the player back when they cancel', async () => {
  const game = await startGame();
  const browser = new Browser();
  const page = await browser.next(`${game.origin}/account/in?to=/city`);
  const back = await browser.next(`${page}&cancel=1`);
  expect(await browser.next(back)).toBe(`${game.origin}/city?signed=cancelled`);
  expect(game.exchanges()).toBe(0);
});

test('gives a new token at each sign-in and ends the old session of this browser', async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  const old = browser.copy();
  await game.signIn('Bea', browser);
  expect(await game.view(browser)).toMatchObject({ username: 'Bea' });
  expect(await game.view(old)).toMatchObject({ state: 'signed-out' });
});

test('tells the game which old accounts belong to the player', async () => {
  const game = await startGame();
  const login = { provider: 'discord', id: '123' };
  const arrive = vi.fn<NonNullable<typeof game.callbacks.arrive>>();
  game.callbacks.arrive = arrive;
  game.service.link('Ada', login);
  await game.signIn('Ada');
  expect(arrive).toHaveBeenCalledExactlyOnceWith({ id: game.service.idOf('Ada'), username: 'Ada' }, [login]);
});

test('starts no session if the game fails to take the player in', async () => {
  const game = await startGame();
  game.callbacks.arrive = () => {
    throw new Error('no room');
  };
  const browser = new Browser();
  game.service.username = 'Ada';
  expect(await browser.next(await game.leave(browser))).toBe(`${game.origin}/?signed=failed`);
  expect(await game.view(browser)).toMatchObject({ state: 'signed-out' });
  expect(game.database.prepare('SELECT * FROM tgl_accounts').all()).toEqual([]);
  expect(game.log).toEqual(['TGL accounts: signing in failed: no room']);
});

test('keeps at most 30 sessions of an account', async () => {
  const game = await startGame();
  const first = await game.signIn('Ada');
  const second = await game.signIn('Ada');
  for (let count = 0; count < 29; count += 1) await game.signIn('Ada');
  expect(await game.view(first)).toMatchObject({ state: 'signed-out' });
  expect(await game.view(second)).toMatchObject({ state: 'signed-in' });
});

test('extends a session once a day, and only when the page asks who is here', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const game = await startGame();
    const browser = await game.signIn('Ada');
    const extended = async (): Promise<boolean> =>
      (await browser.open(`${game.origin}/account`)).headers.has('Set-Cookie');
    expect(await extended()).toBe(false);
    vi.advanceTimersByTime(80 * DAY);
    await browser.open(`${game.origin}/anything`);
    expect(await extended()).toBe(true);
    expect(await extended()).toBe(false);
    vi.advanceTimersByTime(80 * DAY);
    expect(await game.view(browser.copy())).toMatchObject({ state: 'signed-in' });
    vi.advanceTimersByTime(91 * DAY);
    expect(await game.view(browser)).toMatchObject({ state: 'signed-out' });
  } finally {
    vi.useRealTimers();
  }
});

test('leaves other addresses and methods to the game', async () => {
  const game = await startGame();
  const browser = new Browser();
  for (const [method, path] of [
    ['POST', '/account'],
    ['GET', '/account/out'],
    ['POST', '/account/in'],
    ['GET', '/account/nothing'],
    ['GET', '/accounts'],
  ] as const) {
    const response = await browser.open(game.origin + path, { method });
    expect(response.status, `${method} ${path}`).toBe(401);
  }
});
