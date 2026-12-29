import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { expect, onTestFinished, vi } from 'vitest';
import { Accounts } from '../../sdk/src/server';
import type { Env } from '../../src/env';
import { Visit } from '../../src/http/visit';
import { route } from '../../src/router';
import type { Browser } from './browser';
import { GAME_BACK, ORIGIN, SECRETS } from './environment';
import type { World } from './world';

const { origin: GAME, pathname: RETURN_PATH } = new URL(GAME_BACK);
const realFetch = globalThis.fetch;

/** A game that uses our SDK. Its server's requests reach the real service. */
export class SdkGame {
  /** What the service was asked, without what the browser asked. */
  readonly asked: string[] = [];
  readonly told: string[] = [];
  readonly log: string[] = [];
  readonly #database = new DatabaseSync(':memory:');
  readonly #address: string;
  #accounts: Accounts;

  private constructor(address: string) {
    this.#address = address;
    this.#accounts = this.#start();
  }

  static async open(env: Env, world: World): Promise<SdkGame> {
    const server = createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const game = new SdkGame(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    server.on('request', (request, response) => void game.#answer(request, response));
    vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      const { origin, pathname } = new URL(request.url);
      if (origin !== ORIGIN) return world.answer(request);
      game.asked.push(pathname);
      return route(new Visit(request, env), () => undefined);
    });
    onTestFinished(() => {
      game.#accounts.close();
      server.close();
      server.closeAllConnections();
    });
    await game.readChanges(env);
    return game;
  }

  async #answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (await this.#accounts.answer(request, response)) return;
    const player = this.#accounts.player(request);
    if (player === undefined) this.#accounts.refuse(request, response);
    else response.end(player.username);
  }

  /** Starts again, which reads the changes right away, and waits until all are read. */
  async readChanges({ db, feed }: Env): Promise<void> {
    this.#accounts.close();
    this.#accounts = this.#start();
    const after = db.get<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'changes'")?.seq ?? 0;
    await vi.waitFor(() => {
      expect(this.#database.prepare('SELECT feed, after FROM tgl_feed').get()).toEqual({ feed, after });
    });
  }

  #start(): Accounts {
    return new Accounts({
      client: { id: 'cities', secret: SECRETS.cities },
      origin: GAME,
      returnPath: RETURN_PATH,
      database: this.#database,
      game: {
        arrive: ({ username }, logins) => {
          this.told.push(`arrive ${username} ${logins.map(({ provider }) => provider).join(' ')}`);
        },
        merge: (from, into) => {
          this.told.push(`merge ${from} ${into}`);
        },
        remove: (id) => {
          this.told.push(`remove ${id}`);
        },
        disconnect: (id) => {
          this.told.push(`disconnect ${id}`);
        },
      },
      log: (line) => {
        this.log.push(line);
      },
    });
  }

  /** Opens an address of the game in the player's browser, which keeps its cookies apart from those of the service. */
  async visit(
    jar: Map<string, string>,
    address: string,
  ): Promise<{ status: number; to: string; text: string }> {
    const response = await realFetch(this.#address + address.replace(GAME, ''), {
      headers: { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') },
      redirect: 'manual',
    });
    for (const line of response.headers.getSetCookie()) {
      const [, name = '', value = ''] = /^([^=]+)=([^;]*)/u.exec(line) ?? [];
      if (line.includes('Max-Age=0')) jar.delete(name);
      else jar.set(name, value);
    }
    return {
      status: response.status,
      to: response.headers.get('location') ?? '',
      text: await response.text(),
    };
  }

  /** From the button in the game through the service and back. Returns the page the player ends up on. */
  async signIn(jar: Map<string, string>, browser: Browser): Promise<string> {
    const away = await this.visit(jar, '/account/in?to=/city');
    await browser.get(away.to.replace(ORIGIN, ''));
    const { to } = await browser.post('/account/continue');
    return (await this.visit(jar, to)).to;
  }
}
