import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { expect, onTestFinished, vi } from 'vitest';
import { Accounts, type GameCallbacks, type Options, type View } from '../../src/server/index.ts';
import { StandIn, type StandInClient } from '../../src/stand-in/index.ts';
import { Browser } from './browser.ts';

const SECRET = 'a-secret-that-nobody-may-see';
const RETURN_PATH = '/account/back/tgl';

/** A small game: each player has points, which follow merges and deletions. */
export class Game {
  readonly database: DatabaseSync;
  readonly origin: string;
  readonly service: StandIn;
  readonly disconnected: string[] = [];
  readonly log: string[] = [];
  readonly callbacks: GameCallbacks;
  readonly #options: Options;
  accounts: Accounts;

  constructor(options: Pick<Options, 'client' | 'origin' | 'database' | 'returnPath'>, service: StandIn) {
    const { database, origin } = options;
    this.database = database;
    this.origin = origin;
    this.service = service;
    database.exec('CREATE TABLE IF NOT EXISTS points (player TEXT PRIMARY KEY, n INTEGER NOT NULL)');
    this.callbacks = {
      arrive: ({ id }) => {
        database.prepare('INSERT OR IGNORE INTO points VALUES (?, 1)').run(id);
      },
      merge: (from, into) => {
        database
          .prepare(
            `INSERT INTO points SELECT ?, n FROM points WHERE player = ?
             ON CONFLICT DO UPDATE SET n = n + excluded.n`,
          )
          .run(into, from);
        database.prepare('DELETE FROM points WHERE player = ?').run(from);
      },
      remove: (id) => {
        database.prepare('DELETE FROM points WHERE player = ?').run(id);
      },
      disconnect: (id) => {
        this.disconnected.push(id);
      },
    };
    this.#options = {
      ...options,
      service: service.origin,
      game: this.callbacks,
      log: (line) => {
        this.log.push(line);
      },
    };
    this.accounts = new Accounts(this.#options);
  }

  /** Like a new start of the game's server, which asks for news right away. */
  restart(): void {
    this.accounts.close();
    this.accounts = new Accounts(this.#options);
  }

  /** Has read everything there is when it returns. */
  async readChanges(): Promise<void> {
    this.restart();
    await vi.waitFor(() => {
      const { feed, seq } = this.service.state;
      expect(this.position()).toEqual({ feed, after: seq });
    });
  }

  async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (await this.accounts.answer(request, response)) return;
    const player = this.accounts.player(request);
    if (player === undefined) this.accounts.refuse(request, response);
    else response.end(player.id);
  }

  points(): Record<string, unknown> {
    const rows = this.database.prepare('SELECT player, n FROM points').all();
    return Object.fromEntries(rows.map(({ player, n }) => [String(player), n]));
  }

  position(): unknown {
    return this.database.prepare('SELECT feed, after FROM tgl_feed').get();
  }

  async signIn(username: string, browser = new Browser(), to = '/'): Promise<Browser> {
    this.service.username = username;
    const back = await this.leave(browser, to);
    await browser.next(back);
    return browser;
  }

  /** Goes to the service and returns the link that leads back to the game, unopened. */
  async leave(browser: Browser, to = '/'): Promise<string> {
    const query = new URLSearchParams({ to });
    return browser.next(await browser.next(`${this.origin}/account/in?${query.toString()}`));
  }

  async view(browser: Browser): Promise<View> {
    const response = await browser.open(`${this.origin}/account`);
    return (await response.json()) as View;
  }

  async signOut(browser: Browser, origin = this.origin): Promise<number> {
    const { status } = await browser.open(`${this.origin}/account/out`, {
      method: 'POST',
      headers: { Origin: origin },
    });
    return status;
  }

  /** What the browsers and the game's server asked the service for, without the reading of changes. */
  exchanges(): number {
    return this.service.requests.filter((request) => request === 'POST /account/token').length;
  }
}

async function listen(server: Server): Promise<string> {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  server.listen(0, 'localhost', () => {
    resolve(undefined);
  });
  await promise;
  return `http://localhost:${String((server.address() as AddressInfo).port)}`;
}

/** Several clients of one service on one host, told apart by ?side=. */
export async function startGames(ids: string[]): Promise<Game[]> {
  const games = new Map<string, Game>();
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://here');
    const side = searchParams.get('side') ?? pathname.split('/')[4] ?? ids[0] ?? '';
    void games.get(side)?.handle(request, response);
  });
  const origin = await listen(server);
  const returnPathOf = (id: string): string => (id === ids[0] ? RETURN_PATH : `${RETURN_PATH}/${id}`);
  const clients: StandInClient[] = ids.map((id) => ({
    id,
    secrets: [`${SECRET}-${id}`],
    returnAddress: origin + returnPathOf(id),
    seesLogins: true,
  }));
  const service = await StandIn.open({ clients });
  for (const id of ids) {
    const client = { id, secret: `${SECRET}-${id}` };
    const database = new DatabaseSync(':memory:');
    games.set(id, new Game({ client, origin, database, returnPath: returnPathOf(id) }, service));
  }
  onTestFinished(async () => {
    for (const game of games.values()) {
      game.accounts.close();
      game.database.close();
    }
    server.closeAllConnections();
    server.close();
    await service.close();
  });
  return [...games.values()];
}

export async function startGame(): Promise<Game> {
  const [game] = await startGames(['game']);
  if (game === undefined) throw new Error('There is no game.');
  return game;
}
