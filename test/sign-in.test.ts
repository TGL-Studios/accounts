import { beforeEach, describe, expect, it } from 'vitest';
import type { ProviderName } from '../shared/answers';
import { random } from '../src/security/hashing';
import { Browser } from './support/browser';
import { count, GAME_BACK, later, PEOPLE, testEnv } from './support/environment';
import { Game } from './support/game';
import { World } from './support/world';

let world: World;
let env: Env;
let browser: Browser;
beforeEach(async () => {
  world = new World();
  env = await testEnv();
  browser = new Browser(world, env);
});

describe('signing in', () => {
  it.each(['google', 'discord', 'steam'] as const)(
    'creates an account with %s and finds it again',
    async (provider) => {
      await browser.signUp('Bob_1', provider, PEOPLE[provider]);
      expect(await browser.me()).toMatchObject({
        username: 'Bob_1',
        fresh: true,
        logins: [{ provider }],
        sessions: [{ device: 'Chrome on Mac', here: true }],
      });
      const other = new Browser(world, env);
      expect((await other.with(provider, PEOPLE[provider])).to).toBe('/');
      expect((await other.me())['username']).toBe('Bob_1');
    },
  );

  it('writes nothing until the username is chosen', async () => {
    await browser.with('discord', PEOPLE.discord);
    for (const table of ['accounts', 'names', 'logins', 'sessions', 'counters'])
      expect(await count(table)).toBe(0);
  });

  it('never stores or shows a name, an ID, or an address', async () => {
    await browser.signUp('Bob');
    const shown = JSON.stringify(await browser.me());
    expect(shown).not.toContain(PEOPLE.discord);
    const tables = await Promise.all(
      ['accounts', 'names', 'logins', 'sessions', 'counters'].map((t) =>
        env.DB.prepare(`SELECT * FROM ${t}`).all(),
      ),
    );
    const stored = JSON.stringify(tables.map((t) => t.results));
    expect(stored).not.toContain('secret-name');
    expect(stored).not.toContain(browser.ip);
    expect(stored).not.toContain(browser.jar.get('__Host-session'));
    expect(stored).not.toContain('Mozilla');
  });

  it('gives a new token after every sign-in and ends the old one', async () => {
    await browser.signUp('Bob');
    const old = browser.jar.get('__Host-session') ?? '';
    await browser.with('discord', PEOPLE.discord);
    expect(browser.jar.get('__Host-session')).not.toBe(old);
    expect(await count('sessions')).toBe(1);
    const thief = new Browser(world, env);
    thief.jar.set('__Host-session', old);
    expect((await thief.get('/account/me')).status).toBe(401);
  });

  it('sets cookies that scripts and other sites cannot read', async () => {
    await browser.with('discord', PEOPLE.discord);
    const { headers } = await browser.post('/account/create', { username: 'Bob', human: 'human' });
    const session = headers.getSetCookie().find((c) => c.startsWith('__Host-session='));
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(session).toContain(part);
    expect(session).not.toContain('Domain');
  });

  it('extends a session at most once a day and ends it after 90', async () => {
    await browser.signUp('Bob');
    const expires = async (): Promise<number> =>
      (await env.DB.prepare('SELECT expires FROM sessions').first<{ expires: number }>())?.expires ?? 0;
    const first = await expires();
    later(3600);
    await browser.me();
    expect(await expires()).toBe(first);
    later(86_400);
    await browser.me();
    expect(await expires()).toBeGreaterThan(first);
    later(91 * 86_400);
    expect((await browser.get('/account/me')).status).toBe(401);
  });
});

describe('attacks on the way back', () => {
  const start = async (provider: ProviderName, id = PEOPLE[provider]): Promise<URL> => {
    const { to } = await browser.post('/account/start', { provider, purpose: 'sign-in' });
    return new URL(world.signsIn(to, id));
  };

  it('refuses an answer in another browser', async () => {
    const victim = new Browser(world, env);
    await victim.post('/account/start', { provider: 'discord', purpose: 'sign-in' });
    expect((await victim.get((await start('discord')).href)).to).toBe('/problem?why=old');
    expect((await new Browser(world, env).get((await start('discord')).href)).to).toBe('/problem?why=old');
  });

  it('refuses a swapped or doubled state', async () => {
    const back = await start('google');
    back.searchParams.set('state', random(32));
    expect((await browser.get(back.href)).to).toBe('/problem?why=old');
    const twice = await start('google');
    twice.searchParams.append('state', 'x');
    expect((await browser.get(twice.href)).to).toBe('/problem?why=old');
  });

  it('refuses an answer from another provider', async () => {
    const back = await start('discord');
    back.pathname = '/account/back/google';
    expect((await browser.get(back.href)).to).toBe('/problem?why=old');
    const issuer = await start('discord');
    issuer.searchParams.set('iss', 'https://accounts.google.com');
    expect((await browser.get(issuer.href)).to).toBe('/problem?why=old');
    expect(world.calls).toEqual([]);
  });

  it('refuses an answer after 10 minutes, and the same one twice', async () => {
    const back = await start('discord');
    later(601);
    expect((await browser.get(back.href)).to).toBe('/problem?why=old');
    const again = await start('discord');
    expect((await browser.get(again.href)).to).toBe('/username');
    expect((await browser.get(again.href)).to).toBe('/problem?why=old');
  });

  it.each([
    ['aud', 'another-app'],
    ['iss', 'https://evil.example'],
    ['nonce', 'another'],
    ['exp', 1],
    ['sub', ''],
  ])('refuses a Google token with a wrong %s', async (claim, value) => {
    world.claims = { [claim]: value };
    expect((await browser.get((await start('google')).href)).to).toBe(
      '/problem?why=provider&provider=google',
    );
  });

  it('refuses a cookie that was changed or meant for something else', async () => {
    const back = await start('discord');
    const flow = browser.jar.get('__Host-flow') ?? '';
    browser.jar.set('__Host-flow', `${flow.slice(0, -2)}AA`);
    expect((await browser.get(back.href)).to).toBe('/problem?why=old');
    browser.jar.set('__Host-proof', flow);
    expect((await browser.post('/account/create', { username: 'Bob', human: 'human' })).body['error']).toBe(
      'old',
    );
  });

  it('still reads cookies sealed with the old key', async () => {
    const back = await start('discord');
    browser.env = { ...env, COOKIE_KEY: `CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCA,${env.COOKIE_KEY}` };
    expect((await browser.get(back.href)).to).toBe('/username');
  });
});

describe('forged Steam answers', () => {
  const forge = async (change: (q: URLSearchParams) => void): Promise<string> => {
    const { to } = await browser.post('/account/start', { provider: 'steam', purpose: 'sign-in' });
    const back = new URL(world.signsIn(to, PEOPLE.steam));
    change(back.searchParams);
    return (await browser.get(back.href)).to;
  };
  const claim =
    (id: string) =>
    (q: URLSearchParams): void => {
      q.set('openid.claimed_id', id);
      q.set('openid.identity', id);
    };

  it.each<[string, (q: URLSearchParams) => void]>([
    ['another endpoint', (q) => q.set('openid.op_endpoint', 'https://evil.example/openid/login')],
    ['another return address', (q) => q.set('openid.return_to', 'https://evil.example/account/back/steam')],
    [
      'a return address with another state',
      (q) =>
        q.set('openid.return_to', `https://account.tglstudios.com/account/back/steam?state=${random(32)}`),
    ],
    [
      'a claimed ID that is not signed',
      (q) => q.set('openid.signed', 'signed,op_endpoint,identity,return_to,response_nonce,assoc_handle'),
    ],
    ['an ID on another site', claim(`https://evil.example/openid/id/${PEOPLE.steam}`)],
    [
      'an ID with something before it',
      claim(`https://evil.example/?x=https://steamcommunity.com/openid/id/${PEOPLE.steam}`),
    ],
    ['an ID with something after it', claim(`https://steamcommunity.com/openid/id/${PEOPLE.steam}/x`)],
    ['an ID with a new line after it', claim(`https://steamcommunity.com/openid/id/${PEOPLE.steam}\n`)],
    ['an ID with 18 digits', claim(`https://steamcommunity.com/openid/id/${PEOPLE.steam}1`)],
    [
      'two different IDs',
      (q) => q.set('openid.identity', 'https://steamcommunity.com/openid/id/76561198000000002'),
    ],
    [
      'a field that appears twice',
      (q) => q.append('openid.claimed_id', 'https://steamcommunity.com/openid/id/76561198000000002'),
    ],
    ['an old nonce', (q) => q.set('openid.response_nonce', '2020-01-01T00:00:00Zabc')],
    ['another mode', (q) => q.set('openid.mode', 'setup_needed')],
  ])('refuses %s without asking Steam', async (_, change) => {
    expect(await forge(change)).toBe('/problem?why=old');
    expect(world.calls).toEqual([]);
  });

  it('refuses what Steam does not confirm', async () => {
    expect(await forge((q) => q.set('openid.sig', 'bad'))).toBe('/problem?why=old');
    for (const says of ['is_valid:false\n', 'error:is_valid:true\n', 'is_valid:true false\n', '']) {
      world.steamSays = says;
      expect(await forge(() => undefined)).toBe('/problem?why=old');
    }
  });

  it('refuses the same answer twice, even if Steam would confirm it again', async () => {
    const { to } = await browser.post('/account/start', { provider: 'steam', purpose: 'sign-in' });
    const back = world.signsIn(to, PEOPLE.steam);
    const thief = new Browser(world, env);
    for (const [name, value] of browser.jar) thief.jar.set(name, value);
    expect((await browser.get(back)).to).toBe('/username');
    expect((await thief.get(back)).to).toBe('/problem?why=old');
  });
});

describe('who may send a change', () => {
  it.each<[string, Record<string, string>]>([
    ['another origin', { origin: 'https://cities.tglstudios.com' }],
    ['no origin', { origin: '' }],
    ['a null origin', { origin: 'null' }],
    ['another site', { 'sec-fetch-site': 'same-site' }],
    ['a plain form', { 'content-type': 'text/plain' }],
  ])('refuses %s', async (_, headers) => {
    await browser.signUp('Bob');
    const paths = [
      'start',
      'create',
      'continue',
      'cancel',
      'keep',
      'username',
      'unlink',
      'merge',
      'delete',
      'signout',
      'signout-everywhere',
      'sessions/end',
      'passkey/options',
      'passkey/add',
      'passkey/use',
      'passkey/remove',
    ];
    for (const path of paths)
      expect((await browser.send('POST', `/account/${path}`, {}, headers)).body['error'], path).toBe(
        'request',
      );
    expect(await count('accounts', 'delete_at IS NULL')).toBe(1);
    expect(await count('sessions')).toBe(1);
  });

  it('changes nothing by GET and sends no CORS headers', async () => {
    await browser.signUp('Bob');
    for (const path of ['delete', 'signout', 'continue'])
      expect((await browser.get(`/account/${path}`)).status).toBe(404);
    const { headers } = await browser.send('GET', '/account/me', undefined, {
      origin: 'https://evil.example',
    });
    expect([...headers.keys()].filter((name) => name.startsWith('access-control'))).toEqual([]);
    expect(headers.get('cache-control')).toBe('no-store');
  });
});

describe('when something is down', () => {
  it('says which provider is not answering', async () => {
    world.down.add('discord.com');
    expect((await browser.with('discord', PEOPLE.discord)).to).toBe('/problem?why=provider&provider=discord');
  });

  it('keeps everybody signed in and hands out no useless cookie while the database is down', async () => {
    await browser.signUp('Bob');
    await browser.get(await new Game(env).address());
    const before = new Map(browser.jar);
    const broken = {
      prepare: () => {
        throw new Error('D1_ERROR: down');
      },
      batch: () => {
        throw new Error('D1_ERROR: down');
      },
    } as unknown as D1Database;
    browser.env = { ...env, DB: broken };
    const me = await browser.get('/account/me');
    expect([me.status, me.headers.get('retry-after'), me.body['error']]).toEqual([503, '60', 'unavailable']);
    expect((await browser.with('discord', PEOPLE.discord)).to).toBe('/problem?why=unavailable&game=1');
    // Reading works, and only the last step fails.
    const readOnly = { prepare: (query: string) => env.DB.prepare(query), batch: () => broken.batch([]) };
    browser.env = { ...env, DB: readOnly as unknown as D1Database };
    expect((await browser.with('discord', PEOPLE.discord)).to).toBe('/problem?why=unavailable&game=1');
    for (const name of ['__Host-session', '__Host-in', '__Host-game'])
      expect(browser.jar.get(name)).toBe(before.get(name));
    browser.env = env;
    expect((await browser.post('/account/continue')).to).toContain(GAME_BACK);
  });
});
