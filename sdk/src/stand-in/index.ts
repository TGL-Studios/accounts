import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Login } from '../contract.ts';
import { answerGame } from './game-server.ts';
import { signIn } from './sign-in.ts';
import {
  type Account,
  addAccount,
  type Code,
  findAccount,
  newState,
  now,
  type StandInClient,
  type State,
  tellGames,
  type World,
} from './state.ts';

export type { StandInClient } from './state.ts';

export type Trouble = { status: number; retryAfter?: number } | 'silent' | 'cut off';

export class StandIn implements World {
  username: string | undefined;
  trouble: Trouble | undefined;
  readonly requests: string[] = [];
  readonly clients: StandInClient[];
  readonly codes: Map<string, Code> = new Map<string, Code>();
  state: State = newState();
  readonly #server: Server;
  #origin = '';

  private constructor(clients: StandInClient[]) {
    this.clients = clients;
    this.#server = createServer((request, response) => void this.#answer(request, response));
  }

  static async open({ port = 0, clients }: { port?: number; clients: StandInClient[] }): Promise<StandIn> {
    const standIn = new StandIn(clients);
    standIn.#server.listen(port, '127.0.0.1');
    await once(standIn.#server, 'listening');
    const address = standIn.#server.address();
    if (address === null || typeof address === 'string') throw new Error('The stand-in has no port.');
    // The name localhost can lead to another program that has this port on the IPv6 address.
    standIn.#origin = `http://127.0.0.1:${String(address.port)}`;
    return standIn;
  }

  get origin(): string {
    return this.#origin;
  }

  async close(): Promise<void> {
    this.#server.close();
    this.#server.closeAllConnections();
    await once(this.#server, 'close');
  }

  idOf(username: string): string {
    return (findAccount(this.state, username) ?? addAccount(this.state, username)).id;
  }

  ban(
    username: string,
    { until = null, reason = null }: { until?: number | null; reason?: string | null } = {},
  ): void {
    const account = this.#find(username);
    account.isBanned = true;
    account.bannedUntil = until;
    tellGames(this.state, account, 'banned', { until, reason });
  }

  unban(username: string): void {
    const account = this.#find(username);
    account.isBanned = false;
    tellGames(this.state, account, 'unbanned', {});
  }

  rename(username: string, newName: string): void {
    const account = this.#find(username);
    account.username = newName;
    tellGames(this.state, account, 'renamed', { username: newName });
  }

  signOutEverywhere(username: string): void {
    tellGames(this.state, this.#find(username), 'signed_out', { before: now() });
  }

  merge(from: string, into: string): void {
    const [old, kept] = [this.#find(from), this.#find(into)];
    tellGames(this.state, old, 'merged', { into: kept.id, username: kept.username });
    kept.logins.push(...old.logins);
    kept.games = [...new Set([...kept.games, ...old.games])];
    this.#drop(old.id);
  }

  delete(username: string): void {
    const account = this.#find(username);
    tellGames(this.state, account, 'deleted', {});
    this.#drop(account.id);
    this.state.changes = this.state.changes.filter(
      ({ account: id, kind }) => id !== account.id || (kind !== 'renamed' && kind !== 'banned'),
    );
  }

  link(username: string, login: Login): void {
    this.idOf(username);
    this.#find(username).logins.push(login);
  }

  backUp(): State {
    return structuredClone(this.state);
  }

  restore(copy: State): void {
    this.state = { ...structuredClone(copy), feed: newState().feed };
  }

  #find(username: string): Account {
    const account = findAccount(this.state, username);
    if (account === undefined) throw new TypeError(`Nobody is called ${username}.`);
    return account;
  }

  #drop(id: string): void {
    this.state.accounts = this.state.accounts.filter((account) => account.id !== id);
    for (const [code, { account }] of this.codes) if (account === id) this.codes.delete(code);
  }

  async #answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', this.#origin);
    this.requests.push(`${request.method ?? ''} ${url.pathname}`);
    if (this.trouble === 'silent') return;
    if (this.trouble === 'cut off') {
      request.socket.destroy();
      return;
    }
    if (this.trouble !== undefined) {
      const { status, retryAfter } = this.trouble;
      response.writeHead(status, retryAfter === undefined ? {} : { 'Retry-After': String(retryAfter) }).end();
      return;
    }
    if (request.method === 'GET' && url.pathname === '/account/authorize') {
      signIn(this, url.searchParams, response);
    } else {
      await answerGame(this, request, response);
    }
  }
}
