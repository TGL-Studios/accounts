import { random, sha256 } from '../src/security/hashing';

type IssuedCode = {
  provider: 'google' | 'discord';
  id: string;
  challenge: string;
  back: string;
  nonce: string;
};

const discordUser = (request: Request): Response =>
  Response.json({
    id: request.headers.get('authorization')?.replace('Bearer token-', ''),
    username: 'secret-name',
  });

/** Google, Discord, Steam, and Turnstile without a network, as strict as the real ones where it matters. */
export class FakeProviders {
  constructor(readonly hostname: string) {}

  readonly calls: string[] = [];
  readonly codes = new Map<string, IssuedCode>();
  readonly steamNonces = new Set<string>();
  human = true;
  /** What Turnstile says instead of the truth. */
  check: { hostname?: string; action?: string } = {};
  down = new Set<string>();
  claims: Record<string, unknown> = {};
  steamSays: string | undefined;

  async answer(request: Request): Promise<Response> {
    const { hostname, href } = new URL(request.url);
    this.calls.push(href);
    if (this.down.has(hostname)) return new Response('down', { status: 503 });
    if (href === 'https://discord.com/api/users/@me') return discordUser(request);

    const isForm = request.headers.get('content-type') === 'application/x-www-form-urlencoded';
    if (!isForm) return Response.redirect(href, 302);
    const form = new URLSearchParams(await request.text());
    switch (href) {
      case 'https://challenges.cloudflare.com/turnstile/v0/siteverify':
        return this.#turnstile(form);
      case 'https://steamcommunity.com/openid/login':
        return this.#steam(form);
      case 'https://discord.com/api/oauth2/token':
        return this.#token(form, 'discord', ({ id }) => ({ access_token: `token-${id}` }));
      case 'https://oauth2.googleapis.com/token':
        return this.#token(form, 'google', (code) => ({ id_token: this.#googleToken(code) }));
      default:
        throw new Error(`Nobody answers ${href}`);
    }
  }

  #turnstile(form: URLSearchParams): Response {
    const success = this.human && form.get('response') === 'human';
    return Response.json({ success, hostname: this.hostname, action: 'create', ...this.check });
  }

  #steam(form: URLSearchParams): Response {
    const isValid =
      form.get('openid.mode') === 'check_authentication' &&
      form.get('openid.sig') === 'good' &&
      this.steamNonces.has(form.get('openid.response_nonce') ?? '');
    return new Response(
      this.steamSays ?? `ns:http://specs.openid.net/auth/2.0\nis_valid:${String(isValid)}\n`,
    );
  }

  #token(
    form: URLSearchParams,
    provider: IssuedCode['provider'],
    answer: (code: IssuedCode) => Record<string, string>,
  ): Response {
    const name = form.get('code') ?? '';
    const code = this.codes.get(name);
    this.codes.delete(name);
    const isGood =
      code?.provider === provider &&
      form.get('client_secret') === `${provider}-secret` &&
      form.get('redirect_uri') === code.back &&
      sha256(form.get('code_verifier') ?? '') === code.challenge;
    return isGood ? Response.json(answer(code)) : Response.json({ error: 'invalid_grant' }, { status: 400 });
  }

  #googleToken({ id, nonce }: IssuedCode): string {
    const claims = {
      iss: 'https://accounts.google.com',
      aud: 'local-google',
      exp: Date.now() / 1000 + 3600,
      sub: id,
      nonce,
      ...this.claims,
    };
    return `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x`;
  }

  /** What the provider does after somebody signs in there: the address it sends the browser back to. */
  signsIn(to: string, id: string): string {
    const asked = new URL(to);
    const q = asked.searchParams;
    if (asked.hostname === 'steamcommunity.com') {
      const nonce = `${new Date().toISOString().slice(0, 19)}Z${random(8)}`;
      this.steamNonces.add(nonce);
      const back = new URL(q.get('openid.return_to') ?? '');
      const claimed = `https://steamcommunity.com/openid/id/${id}`;
      const fields = {
        ns: 'http://specs.openid.net/auth/2.0',
        mode: 'id_res',
        op_endpoint: 'https://steamcommunity.com/openid/login',
        claimed_id: claimed,
        identity: claimed,
        return_to: back.href,
        response_nonce: nonce,
        assoc_handle: '1',
        signed: 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
        sig: 'good',
      };
      for (const [name, value] of Object.entries(fields)) back.searchParams.set(`openid.${name}`, value);
      return back.href;
    }
    const provider = asked.hostname === 'discord.com' ? 'discord' : 'google';
    if (q.get('code_challenge_method') !== 'S256') throw new Error('Sent without PKCE.');
    const code = random(16);
    this.codes.set(code, {
      provider,
      id,
      challenge: q.get('code_challenge') ?? '',
      back: q.get('redirect_uri') ?? '',
      nonce: q.get('nonce') ?? '',
    });
    const back = new URL(q.get('redirect_uri') ?? '');
    back.search = new URLSearchParams({ code, state: q.get('state') ?? '' }).toString();
    return back.href;
  }
}
