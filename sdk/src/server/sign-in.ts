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

/** A sign-in that is on its way. It is kept in the browser, so starting many of them costs the game nothing. */
type Started = { state: string; verifier: string; to: string; until: number };

/** Where to go on to, and the session's token if someone has signed in. */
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
  /** Until when each state that was already used has to be remembered. */
  readonly #spent = new Map<string, number>();

  constructor(options: Options) {
    const { client, isSecure } = options;
    this.#options = options;
    this.#sealer = new Sealer(client.secret, `sign-in to ${client.id}`);
    this.#cookie = new Cookie(`${client.id}_sign-in`, { lasts: LASTS, isSecure });
  }

  /** Returns where the browser has to go. */
  start(response: ServerResponse, to: string): string {
    const started: Started = { state: newToken(), verifier: newToken(), to, until: now() + LASTS };
    this.#cookie.write(response, this.#sealer.seal(JSON.stringify(started)));
    return this.#options.service.signInAddress(started.state, started.verifier);
  }

  /** `oldToken` is the session that this browser has so far. */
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
    // Nobody else can seal anything with our key.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const started = JSON.parse(text) as Started;
    return started.until > now() ? started : undefined;
  }

  /** Returns false if this sign-in was already finished once. */
  #spend({ state, until }: Started): boolean {
    const time = now();
    for (const [other, end] of this.#spent) if (end <= time) this.#spent.delete(other);
    if (this.#spent.has(state)) return false;
    this.#spent.set(state, until);
    return true;
  }
}
