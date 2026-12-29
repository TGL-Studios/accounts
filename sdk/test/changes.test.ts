import { expect, test, vi } from 'vitest';
import { Browser } from './support/browser.ts';
import { type Game, startGame } from './support/game.ts';

const moves = (game: Game): unknown[] => game.database.prepare('SELECT account FROM tgl_moves').all();

/** Lets the service read the code, but holds its answer back until `release` is called. */
function holdNextExchange(): { arrived: Promise<undefined>; release: () => void } {
  const real = globalThis.fetch;
  const arrived = Promise.withResolvers<undefined>();
  const released = Promise.withResolvers<undefined>();
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (address, init) => {
    const response = await real(address, init);
    if (typeof address === 'string' && address.endsWith('/account/token')) {
      spy.mockRestore();
      arrived.resolve(undefined);
      await released.promise;
    }
    return response;
  });
  return { arrived: arrived.promise, release: () => released.resolve(undefined) };
}

test('follows a new name', async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  game.service.rename('Ada', 'Adele');
  await game.readChanges();
  expect(await game.view(browser)).toMatchObject({ username: 'Adele' });
  expect(game.disconnected).toEqual([]);
});

test('ends the sessions from before "sign out everywhere"', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const game = await startGame();
    const old = await game.signIn('Ada');
    game.service.signOutEverywhere('Ada');
    vi.advanceTimersByTime(1000);
    const fresh = await game.signIn('Ada');
    expect(await game.view(old)).toMatchObject({ state: 'signed-out' });
    expect(await game.view(fresh)).toMatchObject({ state: 'signed-in' });
    expect(game.disconnected).toEqual([game.service.idOf('Ada')]);
  } finally {
    vi.useRealTimers();
  }
});

test('merges and deletes what the game has', async () => {
  const game = await startGame();
  const [ada, bea, cat] = [await game.signIn('Ada'), await game.signIn('Bea'), await game.signIn('Cat')];
  const [adaId, beaId, catId] = ['Ada', 'Bea', 'Cat'].map((name) => game.service.idOf(name));
  game.service.merge('Ada', 'Bea');
  game.service.delete('Cat');
  await game.readChanges();
  expect(game.points()).toEqual({ [beaId ?? '']: 2 });
  expect(game.disconnected).toEqual([adaId, catId]);
  expect(await game.view(ada)).toMatchObject({ state: 'signed-out' });
  expect(await game.view(bea)).toMatchObject({ state: 'signed-in' });
  expect(await game.view(cat)).toMatchObject({ state: 'signed-out' });
  expect(moves(game)).toEqual([]);
});

test('merges into an account that has never been here, or is gone by now', async () => {
  const game = await startGame();
  await game.signIn('Ada');
  const beaId = game.service.idOf('Bea');
  game.service.merge('Ada', 'Bea');
  await game.readChanges();
  expect(game.points()).toEqual({ [beaId]: 1 });
  expect(await game.view(await game.signIn('Bea'))).toMatchObject({ id: beaId });

  game.service.idOf('Dan');
  game.service.merge('Bea', 'Dan');
  const merged = game.service.state.changes.at(-1);
  if (merged !== undefined) Reflect.deleteProperty(merged, 'username');
  game.service.delete('Dan');
  await game.readChanges();
  expect(game.points()).toEqual({});
});

test('neither loses nor repeats a merge when the game crashes in the middle', async () => {
  const game = await startGame();
  await game.signIn('Ada');
  await game.signIn('Bea');
  const [adaId, beaId] = ['Ada', 'Bea'].map((name) => game.service.idOf(name));
  const { merge } = game.callbacks;
  // The work is half done, and then the process ends: nothing of it is written.
  game.callbacks.merge = (from, into) => {
    merge(from, into);
    throw new Error('crash');
  };
  game.service.merge('Ada', 'Bea');
  await game.readChanges();
  expect(game.points()).toEqual({ [adaId ?? '']: 1, [beaId ?? '']: 1 });
  expect(moves(game)).toEqual([{ account: adaId }]);

  game.callbacks.merge = merge;
  game.restart();
  await vi.waitFor(() => expect(moves(game)).toEqual([]));
  game.restart();
  await game.readChanges();
  expect(game.points()).toEqual({ [beaId ?? '']: 2 });
});

test('a bug in the game holds up neither a ban nor the moves of others', async () => {
  const game = await startGame();
  for (const name of ['Ada', 'Bea', 'Cat', 'Dan']) await game.signIn(name);
  const browser = await game.signIn('Eve');
  const [adaId, beaId, catId] = ['Ada', 'Bea', 'Cat'].map((name) => game.service.idOf(name));
  const { merge, remove } = game.callbacks;
  const done: string[] = [];
  game.callbacks.merge = (from, into) => {
    if (from === adaId) throw new Error('bug');
    merge(from, into);
    done.push(from);
  };
  game.callbacks.disconnect = () => {
    throw new Error('another bug');
  };
  game.service.merge('Ada', 'Bea');
  game.service.merge('Bea', 'Cat');
  game.service.delete('Dan');
  game.service.ban('Eve');
  await game.readChanges();
  expect(await game.view(browser)).toMatchObject({ state: 'banned' });
  // Bea's own merge has to wait, or Ada's points would end up with nobody.
  expect(done).toEqual([]);
  expect(moves(game)).toEqual([{ account: adaId }, { account: beaId }]);
  expect(game.log).toContain('TGL accounts: merge failed and will run again: bug');
  expect(game.log).toContain('TGL accounts: disconnect failed: another bug');

  game.callbacks.merge = merge;
  game.callbacks.remove = remove;
  game.restart();
  await vi.waitFor(() => expect(moves(game)).toEqual([]));
  expect(game.points()).toMatchObject({ [catId ?? '']: 3 });
});

test('refuses an async callback, and takes its work back', async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  const { remove } = game.callbacks;
  // @ts-expect-error The types don't allow it either.
  game.callbacks.remove = async (id: string): Promise<void> => {
    remove(id);
    await Promise.reject(new Error('too late'));
  };
  game.service.delete('Ada');
  await game.readChanges();
  expect(await game.view(browser)).toMatchObject({ state: 'signed-out' });
  expect(moves(game)).toHaveLength(1);
  expect(Object.keys(game.points())).toHaveLength(1);
  expect(game.log.join('\n')).toContain('remove must not be async');
});

test('starts over after the service was restored', async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  await game.signIn('Bea');
  const copy = game.service.backUp();
  game.service.rename('Ada', 'Lost');
  await game.readChanges();
  game.service.restore(copy);
  game.service.ban('Ada');
  game.restart();
  await vi.waitFor(() => expect(game.position()).toEqual({ feed: game.service.state.feed, after: 0 }));
  await game.readChanges();
  expect(await game.view(browser)).toMatchObject({ state: 'banned' });
});

test('reads a long list to its end', { timeout: 10_000 }, async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  for (let count = 0; count < 250; count += 1) {
    game.service.ban('Ada', { reason: `Reason ${String(count)}` });
  }
  game.restart();
  await vi.waitFor(
    async () => {
      expect(await game.view(browser)).toMatchObject({ reason: 'Reason 249' });
    },
    { timeout: 8000, interval: 100 },
  );
});

test('a ban that comes in during a sign-in is not lost', async () => {
  const game = await startGame();
  await game.signIn('Bea');
  game.service.username = 'Ada';
  const browser = new Browser();
  const link = await game.leave(browser);
  const { arrived, release } = holdNextExchange();
  const back = browser.next(link);
  await arrived;
  // The service has let Ada in, but the game doesn't know Ada yet.
  game.service.ban('Ada');
  await game.signIn('Cat');
  expect(game.position()).toMatchObject({ after: game.service.state.seq });
  release();
  await back;
  expect(await game.view(browser)).toMatchObject({ state: 'banned' });
});

test('two sign-ins at once leave the list in the right place', async () => {
  const game = await startGame();
  const ada = await game.signIn('Ada');
  game.service.username = 'Bea';
  const [one, two] = [new Browser(), new Browser()];
  const links = [await game.leave(one), await game.leave(two)];
  const { arrived, release } = holdNextExchange();
  const first = one.next(links[0] ?? '');
  await arrived;
  game.service.ban('Ada');
  await two.next(links[1] ?? '');
  expect(await game.view(ada)).toMatchObject({ state: 'banned' });
  release();
  await first;
  const { feed, seq } = game.service.state;
  expect(game.position()).toEqual({ feed, after: seq });
  expect(await game.view(ada)).toMatchObject({ state: 'banned' });
  expect(await game.view(one)).toMatchObject({ state: 'signed-in', username: 'Bea' });
  expect(await game.view(two)).toMatchObject({ state: 'signed-in', username: 'Bea' });
});
