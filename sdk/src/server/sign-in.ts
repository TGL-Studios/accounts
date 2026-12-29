import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Outcome } from '../view.ts';
import { now } from './clock.ts';
import { Cookie } from './cookies.ts';
import { isSame, isSealed, newToken, Sealer } from './crypto.ts';
import type { Log } from './game.ts';
import type { Players } from './players.ts';
import { ServiceError } from './service-error.ts';
import type { Client, Service } from './service.ts';

const LASTS = 600;

type Started = { state: string; verifier: string; to: string; until: number };

export type Arrival = { outcome: Outcome; to: string | undefined; token?: string };

type Options = {
  client: Client;
  isSecure: boolean;
  service: Service;
  players: Players;
  log: Log;
};

export class SignIn {
  readonly #options: Options;
  readonly #sealer: Sealer;
  readonly #cookie: Cookie;
  readonly #spent = new Map<string, number>();

  constructor(options: Options) {
    const { client, isSecure } = options;
    this.#options = options;
    this.#sealer = new Sealer(client.secret, `sign-in to ${client.id}`);
    this.#cookie = new Cookie(`${client.id}_sign-in`, { lasts: LASTS, isSecure });
  }

  start(response: ServerResponse, to: string): string {
    const started: Started = { state: newToken(), verifier: newToken(), to, until: now() + LASTS };
    this.#cookie.write(response, this.#sealer.seal(JSON.stringify(started)));
    return this.#options.service.signInAddress(started.state, started.verifier);
  }

  async finish(
    request: IncomingMessage,
    response: ServerResponse,
    { query, oldToken }: { query: URLSearchParams; oldToken: string | undefined },
  ): Promise<Arrival> {
    const started = this.#open(this.#cookie.read(request));
    const isOurs =
      started !== undefined &&
      isSame(query.get('state') ?? '', started.state) &&
      query.get('iss') === this.#options.service.origin;
    // The cookie stays, because it may belong to a sign-in in another tab.
    if (!isOurs) return { outcome: 'failed', to: undefined };
    this.#cookie.drop(response);
    const { to } = started;
    if (query.get('error') === 'access_denied') return { outcome: 'cancelled', to };
    const code = query.get('code') ?? '';
    const isGenuine = isSealed(code, started.state, this.#options.client.secret);
    if (!isGenuine || !this.#spend(started)) return { outcome: 'failed', to };
    const answer = await this.#exchange(started, code, oldToken);
    return { ...answer, to };
  }

  async #exchange(
    { verifier }: Started,
    code: string,
    oldToken: string | undefined,
  ): Promise<Omit<Arrival, 'to'>> {
    const { log, players, service } = this.#options;
    try {
      const token = await players.signIn((known) => service.exchange(code, verifier, known), oldToken);
      return token === undefined ? { outcome: 'failed' } : { outcome: 'in', token };
    } catch (error) {
      log('signing in failed', error);
      const isTheirFault = error instanceof ServiceError && error.trouble !== 'refused';
      return { outcome: isTheirFault ? 'down' : 'failed' };
    }
  }

  #open(sealed: string | undefined): Started | undefined {
    const text = sealed === undefined ? undefined : this.#sealer.open(sealed);
    if (text === undefined) return undefined;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Nobody else can seal with our key.
    const started = JSON.parse(text) as Started;
    return started.until > now() ? started : undefined;
  }

  #spend({ state, until }: Started): boolean {
    const time = now();
    for (const [other, end] of this.#spent) if (end <= time) this.#spent.delete(other);
    if (this.#spent.has(state)) return false;
    this.#spent.set(state, until);
    return true;
  }
}
