import { expect, test, vi } from 'vitest';
import type { Players } from '../src/server/players.ts';
import { Reader } from '../src/server/reader.ts';
import { ServiceError } from '../src/server/service-error.ts';
import type { Service } from '../src/server/service.ts';
import type { StandIn } from '../src/stand-in/index.ts';
import { Browser } from './support/browser.ts';
import { startGame } from './support/game.ts';

const troubles: [NonNullable<StandIn['trouble']>, string][] = [
  ['cut off', 'no useful answer (UND_ERR_SOCKET)'],
  [{ status: 503, retryAfter: 60 }, 'it answered 503'],
  [{ status: 401 }, "it doesn't know this client ID with this secret"],
  [{ status: 403 }, "it doesn't let this server's address in"],
  [{ status: 429, retryAfter: 60 }, 'it gets too many requests from us'],
  [{ status: 200 }, 'no useful answer (SyntaxError)'],
  [{ status: 302 }, 'no useful answer (TypeError)'],
];

test.for(troubles)('a sign-in ends well when the service has a problem: %j', async ([trouble, reason]) => {
  const game = await startGame();
  await game.readChanges();
  game.service.username = 'Ada';
  const browser = new Browser();
  const link = await game.leave(browser, '/city');
  game.service.trouble = trouble;
  expect(await browser.next(link)).toBe(`${game.origin}/city?signed=down`);
  expect(game.log).toEqual([`TGL accounts: signing in failed: ${reason}`]);

  const isDown = typeof trouble === 'string' || trouble.status !== 429;
  expect(await game.view(browser)).toEqual({ canSignIn: !isDown, state: 'signed-out' });
  const next = await browser.next(`${game.origin}/account/in?to=/city`);
  if (isDown) expect(next).toBe(`${game.origin}/city?signed=down`);
  else expect(next).toContain('/account/authorize');
});

test('says so when the service refuses the code', async () => {
  const game = await startGame();
  game.service.username = 'Ada';
  const browser = new Browser();
  const link = await game.leave(browser);
  game.service.codes.clear();
  expect(await browser.next(link)).toBe(`${game.origin}/?signed=failed`);
  expect(await game.view(browser)).toMatchObject({ canSignIn: true });
});

test('keeps players signed in while the service is away', async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  game.service.trouble = 'cut off';
  game.restart();
  await vi.waitFor(async () => {
    expect(await game.view(browser)).toMatchObject({ canSignIn: false, state: 'signed-in' });
  });
  expect((await browser.open(`${game.origin}/anything`)).status).toBe(200);
});

test('stops waiting for a service that never answers', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('late', 'TimeoutError')), 50);
    return controller.signal;
  });
  const game = await startGame();
  await game.readChanges();
  game.service.username = 'Ada';
  const browser = new Browser();
  const link = await game.leave(browser);
  game.service.trouble = 'silent';
  expect(await browser.next(link)).toBe(`${game.origin}/?signed=down`);
  expect(timeout).toHaveBeenCalledWith(10_000);
  timeout.mockRestore();
});

test('answers with an error, not a crash, when the database is closed', async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  game.accounts.close();
  game.database.exec('DROP TABLE tgl_sessions');
  expect((await browser.open(`${game.origin}/account`)).status).toBe(500);
});

const nothing = (): void => undefined;
const quiet = { feed: 'a', reset: false, last: 0, more: false, changes: [] };

function readerWith(readNews: () => Promise<typeof quiet>): Reader {
  const service = { readNews } as unknown as Service;
  const position = { feed: 'a', after: 5 };
  const players = { tidy: nothing, apply: nothing, position } as unknown as Players;
  return new Reader({ service, players, log: nothing });
}

/** Reads from a service that gives these answers, and returns how long the reader waits before each question. */
async function waitsWith(answers: (typeof quiet | ServiceError)[], rounds: number): Promise<number[]> {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  try {
    const asked: number[] = [];
    let running = 0;
    const readNews = async (): Promise<typeof quiet> => {
      running += 1;
      expect(running).toBe(1);
      asked.push(Date.now());
      const answer = answers[asked.length - 1] ?? quiet;
      await Promise.resolve();
      running -= 1;
      if (answer instanceof ServiceError) throw answer;
      return answer;
    };
    const reader = readerWith(readNews);
    while (asked.length <= rounds) await vi.advanceTimersToNextTimerAsync();
    reader.close();
    expect(vi.getTimerCount()).toBe(0);
    return asked.slice(1).map((time, index) => time - (asked[index] ?? 0));
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
}

test('asks every five minutes, and sooner when there is more', async () => {
  expect(await waitsWith([quiet, { ...quiet, more: true }, { ...quiet, reset: true }], 4)).toEqual([
    300_000, 2500, 2500, 300_000,
  ]);
});

test('waits longer after each failure, and as long as the service says', async () => {
  const down = new ServiceError('down', 'away');
  expect(
    await waitsWith(
      Array.from({ length: 8 }, () => down),
      9,
    ),
  ).toEqual([5000, 10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000, 300_000]);
  expect(await waitsWith([new ServiceError('busy', 'slow down', 900), down], 2)).toEqual([900_000, 10_000]);
});

test('asks sooner when a player wants to sign in, but not before the service allows it', async () => {
  vi.useFakeTimers();
  try {
    const asked: number[] = [];
    const start = Date.now();
    let error = new ServiceError('down', 'away');
    const readNews = (): Promise<never> => {
      asked.push(Date.now() - start);
      return Promise.reject(error);
    };
    const reader = readerWith(readNews);
    await vi.advanceTimersByTimeAsync(200_000);
    asked.length = 0;
    for (let count = 0; count < 100; count += 1) reader.hurry();
    error = new ServiceError('busy', 'slow down', 60);
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toEqual([200_000]);
    reader.hurry();
    await vi.advanceTimersByTimeAsync(59_000 - 5000);
    expect(asked).toHaveLength(1);
    reader.close();
  } finally {
    vi.useRealTimers();
  }
});
