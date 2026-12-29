import type { IncomingMessage, ServerResponse } from 'node:http';

/** The normal game and its beta can share a host, so each cookie is named after the client. */
export class Cookie {
  readonly #name: string;
  readonly #lasts: number;
  readonly #isSecure: boolean;

  constructor(name: string, options: { lasts: number; isSecure: boolean }) {
    this.#name = options.isSecure ? `__Host-${name}` : name;
    this.#lasts = options.lasts;
    this.#isSecure = options.isSecure;
  }

  read(request: IncomingMessage): string | undefined {
    const start = `${this.#name}=`;
    const pairs = (request.headers.cookie ?? '').split(';').map((pair) => pair.trim());
    const value = pairs.find((pair) => pair.startsWith(start))?.slice(start.length);
    return value === '' ? undefined : value;
  }

  write(response: ServerResponse, value: string): void {
    this.#send(response, value, this.#lasts);
  }

  drop(response: ServerResponse): void {
    this.#send(response, '', 0);
  }

  #send(response: ServerResponse, value: string, seconds: number): void {
    const secure = this.#isSecure ? '; Secure' : '';
    response.appendHeader(
      'Set-Cookie',
      `${this.#name}=${value}; Path=/; Max-Age=${String(seconds)}; HttpOnly; SameSite=Lax${secure}`,
    );
  }
}
