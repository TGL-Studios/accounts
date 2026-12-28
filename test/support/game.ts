import worker from '../../src/index';
import { random, sha256 } from '../../src/security/hashing';
import type { Browser } from './browser';
import { GAME_BACK, ORIGIN, SECRETS } from './environment';

export class Game {
  readonly verifier = random(32);
  readonly state = random(16);
  constructor(
    readonly env: Env,
    readonly id: keyof typeof SECRETS = 'vibetropolis',
    readonly back = GAME_BACK,
  ) {}

  async address(more: Record<string, string> = {}): Promise<string> {
    const query = new URLSearchParams({
      client_id: this.id,
      redirect_uri: this.back,
      response_type: 'code',
      state: this.state,
      code_challenge: await sha256(this.verifier),
      code_challenge_method: 'S256',
      ...more,
    });
    return `/account/authorize?${query.toString()}`;
  }

  async ask(
    method: string,
    path: string,
    form?: Record<string, string>,
    secret = SECRETS[this.id],
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const response = await worker.fetch(
      new Request(new URL(path, ORIGIN), {
        method,
        headers: {
          authorization: `Basic ${btoa(`${this.id}:${secret}`)}`,
          ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        },
        ...(form ? { body: new URLSearchParams(form).toString() } : {}),
      }),
      this.env,
    );
    return { status: response.status, body: await response.json() };
  }

  swap = (
    to: string,
    more: Record<string, string> = {},
  ): Promise<{ status: number; body: Record<string, unknown> }> =>
    this.ask('POST', '/account/token', {
      grant_type: 'authorization_code',
      code: new URL(to).searchParams.get('code') ?? '',
      redirect_uri: this.back,
      code_verifier: this.verifier,
      ...more,
    });

  async enter(browser: Browser): Promise<Record<string, unknown>> {
    await browser.get(await this.address());
    const { to } = await browser.post('/account/continue');
    return (await this.swap(to)).body;
  }

  changes = async (after = 0): Promise<Record<string, unknown>[]> =>
    (await this.ask('GET', `/account/changes?feed=${this.env.FEED}&after=${after}`)).body[
      'changes'
    ] as Record<string, unknown>[];
}
