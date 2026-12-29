import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Player, View } from '../view.ts';
import { Cookie } from './cookies.ts';
import { type Options, type ReadyOptions, readOptions } from './options.ts';
import { Pages } from './pages.ts';
import { Players } from './players.ts';
import { Reader } from './reader.ts';
import { Service } from './service.ts';
import { type Session, SESSION_LASTS } from './sessions.ts';
import { SignIn } from './sign-in.ts';

/** TGL accounts on a game's server. */
export class Accounts {
  readonly #options: ReadyOptions;
  readonly #service: Service;
  readonly #players: Players;
  readonly #reader: Reader;
  readonly #signIn: SignIn;
  readonly #cookie: Cookie;
  readonly #pages: Pages;

  constructor(options: Options) {
    const ready = readOptions(options);
    const { basePath, client, log, origin, returnPath } = ready;
    const isSecure = origin.startsWith('https:');
    const service = new Service(ready.service, client, origin + returnPath);
    const players = new Players(ready.database, ready.game, log);
    this.#options = ready;
    this.#service = service;
    this.#players = players;
    this.#reader = new Reader({ service, players, log });
    this.#signIn = new SignIn({ client, isSecure, service, players, log });
    this.#cookie = new Cookie(client.id, { lasts: SESSION_LASTS, isSecure });
    this.#pages = new Pages(origin, [basePath, returnPath]);
  }

  /** Answers the requests that are ours. Returns false for any other. */
  async answer(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
    const { log } = this.#options;
    const [path = '', search = ''] = (request.url ?? '').split(/\?(.*)/su, 2);
    try {
      return await this.#route(request, response, { path, query: new URLSearchParams(search) });
    } catch (error) {
      log(`answering ${path} failed`, error);
      if (response.headersSent) response.destroy();
      else response.writeHead(500, { 'Cache-Control': 'no-store' }).end();
      return true;
    }
  }

  /** Who sent this request, also when it opens a WebSocket. Nobody if they are banned. */
  player(request: IncomingMessage): Player | undefined {
    const session = this.#sessionOf(request);
    return session?.ban === undefined ? session?.player : undefined;
  }

  /** Answers a request that needs a player when there is none. */
  refuse(request: IncomingMessage, response: ServerResponse): void {
    const view = this.#viewOf(this.#sessionOf(request));
    this.#send(response, view.state === 'banned' ? 403 : 401, view);
  }

  /** Call it before closing the database. */
  close(): void {
    this.#reader.close();
    this.#service.close();
  }

  async #route(
    request: IncomingMessage,
    response: ServerResponse,
    { path, query }: { path: string; query: URLSearchParams },
  ): Promise<boolean> {
    const { basePath, returnPath } = this.#options;
    switch (`${request.method ?? ''} ${path}`) {
      case `GET ${basePath}`:
        this.#showView(request, response);
        return true;
      case `GET ${basePath}/in`:
        this.#leave(request, response, query.get('to'));
        return true;
      case `POST ${basePath}/out`:
        this.#signOut(request, response);
        return true;
      case `GET ${returnPath}`:
        await this.#comeBack(request, response, query);
        return true;
      default:
        return false;
    }
  }

  #sessionOf(request: IncomingMessage): Session | undefined {
    return this.#players.session(this.#cookie.read(request));
  }

  #showView(request: IncomingMessage, response: ServerResponse): void {
    const token = this.#cookie.read(request);
    const session = this.#players.session(token);
    if (this.#players.extend(token, session)) this.#cookie.write(response, token);
    this.#send(response, 200, this.#viewOf(session));
  }

  #leave(request: IncomingMessage, response: ServerResponse, to: string | null): void {
    const page = this.#pages.at(to);
    const path = page.href.slice(page.origin.length);
    if (this.#sessionOf(request)?.ban !== undefined) {
      // The game's page shows them the ban, without a question to the service.
      this.#redirect(response, page.href);
    } else if (this.#service.isUp) {
      this.#redirect(response, this.#signIn.start(response, path));
    } else {
      this.#reader.hurry();
      this.#redirect(response, this.#pages.withOutcome(path, 'down').href);
    }
  }

  async #comeBack(request: IncomingMessage, response: ServerResponse, query: URLSearchParams): Promise<void> {
    const oldToken = this.#cookie.read(request);
    const { outcome, to, token } = await this.#signIn.finish(request, response, { query, oldToken });
    if (token !== undefined) this.#cookie.write(response, token);
    // Someone who is signed in only went back to an old link in the browser's history.
    const isOldLink = to === undefined && this.#players.session(oldToken) !== undefined;
    const page = isOldLink ? this.#pages.at('/') : this.#pages.withOutcome(to, outcome);
    this.#redirect(response, page.href);
  }

  #signOut(request: IncomingMessage, response: ServerResponse): void {
    const isFromGame = request.headers.origin === this.#options.origin;
    if (isFromGame) {
      this.#players.signOut(this.#cookie.read(request));
      this.#cookie.drop(response);
    }
    response.writeHead(isFromGame ? 204 : 403, { 'Cache-Control': 'no-store' }).end();
  }

  #viewOf(session: Session | undefined): View {
    const canSignIn = this.#service.isUp;
    if (session === undefined) return { canSignIn, state: 'signed-out' };
    const { ban, player } = session;
    if (ban !== undefined) return { canSignIn, state: 'banned', username: player.username, ...ban };
    return { canSignIn, state: 'signed-in', ...player };
  }

  #send(response: ServerResponse, status: number, view: View): void {
    response
      .writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify(view));
  }

  #redirect(response: ServerResponse, address: string): void {
    // The address of the page we are on can hold a code, which is nobody else's business.
    response
      .writeHead(302, { Location: address, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
      .end();
  }
}
