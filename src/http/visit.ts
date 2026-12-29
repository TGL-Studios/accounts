import type { Env } from '../env';
import { seal, unseal, type Purpose, type Sealed } from '../security/sealing';
import { LASTS } from '../settings';
import { Cookies } from './cookies';
import { ANSWER_HEADERS } from './headers';
import { parseObject, type JsonObject } from './json';
import { Refusal } from './refusal';

export const LONGEST_BODY = 16_384;

const SEALED_FOR: Readonly<Record<Purpose, number>> = {
  game: LASTS.gameVisit,
  flow: LASTS.flow,
  proof: LASTS.proof,
};

export class Visit {
  readonly url: URL;
  readonly cookies: Cookies;

  constructor(
    readonly request: Request,
    readonly env: Env,
  ) {
    this.url = new URL(request.url);
    this.cookies = new Cookies(request.headers.get('cookie'));
  }

  /** A field of the address that must be there exactly once. Otherwise an empty string. */
  query(name: string): string {
    const values = this.url.searchParams.getAll(name);
    return values.length === 1 ? (values[0] ?? '') : '';
  }

  unseal<P extends Purpose>(purpose: P): Sealed[P] | undefined {
    return unseal(this.env, purpose, this.cookies.get(purpose));
  }

  seal<P extends Purpose>(purpose: P, data: Sealed[P]): void {
    this.cookies.set(purpose, seal(this.env, purpose, data, SEALED_FOR[purpose]));
  }

  async change(): Promise<JsonObject> {
    const { headers } = this.request;
    const site = headers.get('sec-fetch-site') ?? 'same-origin';
    if (headers.get('origin') !== this.env.origin || site !== 'same-origin')
      throw new Refusal('request', 403);
    const body = parseObject(await this.text('application/json'));
    if (body === undefined) throw new Refusal('request');
    return body;
  }

  /** The listener has already refused a body that is too long. */
  text(type: string): Promise<string> {
    const { headers } = this.request;
    if (headers.get('content-type')?.split(';')[0]?.trim() !== type) throw new Refusal('request', 415);
    return this.request.text();
  }

  json(data: JsonObject, status = 200, headers: Readonly<Record<string, string>> = {}): Response {
    return this.#respond(JSON.stringify(data), status, { 'content-type': 'application/json', ...headers });
  }

  file(content: Blob, name: string, made: Date): Response {
    return this.#respond(content, 200, {
      'content-type': 'application/octet-stream',
      'content-length': String(content.size),
      'content-disposition': `attachment; filename="${name}"`,
      'last-modified': made.toUTCString(),
    });
  }

  redirect(location: string): Response {
    return this.#respond(null, 303, { location });
  }

  #respond(body: string | Blob | null, status: number, more: Readonly<Record<string, string>>): Response {
    const headers = new Headers({ ...ANSWER_HEADERS, ...more });
    for (const cookie of this.cookies.headers()) headers.append('set-cookie', cookie);
    return new Response(body, { status, headers });
  }
}

export function requiredText(body: JsonObject, name: string, longest = 200): string {
  const value = body[name];
  if (typeof value !== 'string' || value === '' || value.length > longest) throw new Refusal('request');
  return value;
}
