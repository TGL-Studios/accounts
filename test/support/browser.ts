import { expect } from 'vitest';
import type { ProviderName } from '../../shared/answers';
import type { Env } from '../../src/env';
import { Visit } from '../../src/http/visit';
import { route } from '../../src/router';
import { ORIGIN, PEOPLE } from './environment';
import type { World } from './world';

export type Reply = { status: number; to: string; body: Record<string, unknown>; headers: Headers };

let lastAddress = 0;

export class Browser {
  readonly jar = new Map<string, string>();
  ip = `203.0.${Math.floor(++lastAddress / 250)}.${lastAddress % 250}`;
  agent =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

  constructor(
    readonly world: World,
    public env: Env,
  ) {}

  async send(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Reply> {
    const response = await route(
      new Visit(
        new Request(new URL(path, ORIGIN), {
          method,
          headers: {
            'cf-connecting-ip': this.ip,
            'user-agent': this.agent,
            ...(this.jar.size > 0
              ? { cookie: [...this.jar].map(([name, value]) => `${name}=${value}`).join('; ') }
              : {}),
            ...(method === 'POST' ? { origin: ORIGIN, 'content-type': 'application/json' } : {}),
            ...headers,
          },
          ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
        }),
        this.env,
      ),
      () => undefined,
    );
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const at = pair.indexOf('=');
      if (line.includes('Max-Age=0')) this.jar.delete(pair.slice(0, at));
      else this.jar.set(pair.slice(0, at), pair.slice(at + 1));
    }
    const text = await response.text();
    const data = text.startsWith('{') ? (JSON.parse(text) as Record<string, unknown>) : {};
    return {
      status: response.status,
      to: response.headers.get('location') ?? (typeof data['to'] === 'string' ? data['to'] : ''),
      body: data,
      headers: response.headers,
    };
  }

  get = (path: string): Promise<Reply> => this.send('GET', path);
  post = (path: string, body: unknown = {}): Promise<Reply> => this.send('POST', path, body);

  /** From pressing the provider's button to being back with us. */
  async with(provider: ProviderName, id: string, purpose = 'sign-in'): Promise<Reply> {
    const { to } = await this.post('/account/start', { provider, purpose });
    return this.get(this.world.signsIn(to, id));
  }

  async signUp(
    username: string,
    provider: ProviderName = 'discord',
    id: string = PEOPLE[provider],
  ): Promise<void> {
    expect((await this.with(provider, id)).to).toBe('/username');
    expect((await this.post('/account/create', { username, human: 'human' })).to).toBe('/second');
  }

  me = async (): Promise<Record<string, unknown>> => (await this.get('/account/me')).body;
}
