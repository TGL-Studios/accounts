import type { News, Position, Welcome } from '../contract.ts';
import { newsFrom, welcomeFrom } from './answers.ts';
import { sha256 } from './crypto.ts';
import { ServiceError } from './service-error.ts';

const PATIENCE = 10_000;

export type Client = { id: string; secret: string };

function secondsFrom(header: string | null): number {
  if (header === null) return 0;
  const seconds = /^\d+$/u.test(header) ? Number(header) : (Date.parse(header) - Date.now()) / 1000;
  return Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : 0;
}

function errorFor(response: Response): ServiceError {
  const retryAfter = secondsFrom(response.headers.get('Retry-After'));
  switch (response.status) {
    case 400:
      return new ServiceError('refused', 'it refused the request');
    case 401:
      return new ServiceError('down', "it doesn't know this client ID with this secret", retryAfter);
    case 403:
      return new ServiceError('down', "it doesn't let this server's address in", retryAfter);
    case 429:
      return new ServiceError('busy', 'it gets too many requests from us', retryAfter);
    default:
      return new ServiceError('down', `it answered ${String(response.status)}`, retryAfter);
  }
}

/** The name of what went wrong, because the message of a failed fetch only says that it failed. */
function causeOf(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  const { cause } = error;
  return cause instanceof Error && 'code' in cause ? String(cause.code) : error.name;
}

/** The account service, as the game's server sees it. */
export class Service {
  readonly origin: string;
  readonly #client: Client;
  readonly #returnAddress: string;
  readonly #closing = new AbortController();
  #isUp = true;

  constructor(origin: string, client: Client, returnAddress: string) {
    this.origin = origin;
    this.#client = client;
    this.#returnAddress = returnAddress;
  }

  get isUp(): boolean {
    return this.#isUp;
  }

  signInAddress(state: string, verifier: string): string {
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: this.#client.id,
      redirect_uri: this.#returnAddress,
      state,
      code_challenge: sha256(verifier),
      code_challenge_method: 'S256',
    });
    return `${this.origin}/account/authorize?${query.toString()}`;
  }

  exchange(code: string, verifier: string, known: Position): Promise<Required<Welcome>> {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: this.#returnAddress,
      feed: known.feed,
      after: String(known.after),
    });
    return this.#ask('/account/token', { method: 'POST', body }, welcomeFrom);
  }

  readNews(known: Position): Promise<News> {
    const query = new URLSearchParams({ feed: known.feed, after: String(known.after) });
    return this.#ask(`/account/changes?${query.toString()}`, {}, newsFrom);
  }

  close(): void {
    this.#closing.abort();
  }

  async #ask<Answer>(path: string, init: RequestInit, parse: (value: unknown) => Answer): Promise<Answer> {
    try {
      const answer = await this.#fetch(path, init, parse);
      this.#isUp = true;
      return answer;
    } catch (error) {
      const known =
        error instanceof ServiceError
          ? error
          : new ServiceError('down', `no useful answer (${causeOf(error)})`);
      this.#isUp = known.trouble !== 'down';
      throw known;
    }
  }

  async #fetch<Answer>(path: string, init: RequestInit, parse: (value: unknown) => Answer): Promise<Answer> {
    const { id, secret } = this.#client;
    const response = await fetch(this.origin + path, {
      ...init,
      headers: {
        Accept: 'application/json',
        Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
      },
      // The secret goes to this address and no other.
      redirect: 'error',
      signal: AbortSignal.any([AbortSignal.timeout(PATIENCE), this.#closing.signal]),
    });
    if (response.ok) return parse(await response.json());
    await response.body?.cancel();
    throw errorFor(response);
  }
}
