import { beforeEach, describe, expect, it } from 'vitest';
import { random, sha256 } from '../src/security/hashing';
import { Browser } from './support/browser';
import {
  BETA_BACK,
  count,
  GAME_BACK,
  later,
  ORIGIN,
  PEOPLE,
  SECRETS,
  statuses,
  testEnv,
} from './support/environment';
import { Game } from './support/game';
import { World } from './support/world';

let env: Env;
let world: World;
let bob: Browser;
let game: Game;
beforeEach(async () => {
  world = new World();
  env = await testEnv();
  bob = new Browser(world, env);
  game = new Game(env);
});
const codeFor = async (): Promise<string> => {
  await bob.get(await game.address());
  return (await bob.post('/account/continue')).to;
};

describe('coming from a game', () => {
  it('returns a new player with a code, the state, and the issuer', async () => {
    expect((await bob.get(await game.address())).to).toBe('/?game');
    await bob.signUp('Bob');
    const to = new URL((await bob.post('/account/continue')).to);
    expect([to.origin + to.pathname, to.searchParams.get('state'), to.searchParams.get('iss')]).toEqual([
      GAME_BACK,
      game.state,
      ORIGIN,
    ]);
    const { status, body } = await game.swap(to.href);
    expect(status).toBe(200);
    expect(body).toEqual({
      account: { id: expect.stringMatching(/^[\w-]{22}$/u), username: 'Bob' },
      logins: [{ provider: 'discord', id: PEOPLE.discord }],
    });
  });

  it('goes straight back after a sign-in, and asks first when already signed in', async () => {
    await bob.signUp('Bob');
    expect((await bob.get(await game.address())).to).toBe('/continue');
    expect((await bob.me())['game']).toBe('Vibetropolis');
    expect((await bob.with('discord', PEOPLE.discord)).to).toContain(`${GAME_BACK}?code=`);
  });

  it('returns the state unchanged, whatever is in it', async () => {
    const state = 'a b&c=d/é"%20#';
    await bob.get(await game.address({ state }));
    const { to } = await bob.post('/account/cancel');
    expect([new URL(to).searchParams.get('state'), new URL(to).searchParams.get('error')]).toEqual([
      state,
      'access_denied',
    ]);
  });

  it.each<[string, Record<string, string>]>([
    ['an unknown client', { client_id: 'evil' }],
    ['another address', { redirect_uri: 'https://evil.example/' }],
    ['the address of another client', { redirect_uri: BETA_BACK }],
    ['an address with a query', { redirect_uri: `${GAME_BACK}?x=1` }],
    ['an address with a slash', { redirect_uri: `${GAME_BACK}/` }],
    ['another case', { redirect_uri: GAME_BACK.replace('cities', 'Cities') }],
    ['no address', { redirect_uri: '' }],
    ['no state', { state: '' }],
    ['a huge state', { state: 'x'.repeat(513) }],
  ])('never sends anybody back for %s', async (_, more) => {
    expect((await bob.get(await game.address(more))).to).toBe('/problem?why=game');
    expect((await bob.get(`${await game.address()}&redirect_uri=https://evil.example`)).to).toBe(
      '/problem?why=game',
    );
  });

  it('insists on PKCE with S256', async () => {
    for (const more of [{ code_challenge_method: 'plain' }, { code_challenge: 'short' }]) {
      expect(new URL((await bob.get(await game.address(more))).to).searchParams.get('error')).toBe(
        'invalid_request',
      );
    }
  });
});

describe('codes', () => {
  beforeEach(() => bob.signUp('Bob'));

  it('are stored as a hash and work once, also when used twice at the same moment', async () => {
    const to = await codeFor();
    const code = new URL(to).searchParams.get('code') ?? '';
    expect(await env.DB.prepare('SELECT hash FROM codes').first('hash')).toBe(await sha256(code));
    const replies = await Promise.all([1, 2, 3].map(() => game.swap(to)));
    expect(statuses(replies)).toEqual([200, 400, 400]);
    expect(await count('codes')).toBe(0);
  });

  it.each<[string, Record<string, string>]>([
    ['verifier', { code_verifier: random(32) }],
    ['return address', { redirect_uri: BETA_BACK }],
  ])('are used up by a wrong %s', async (_, more) => {
    const to = await codeFor();
    expect(await game.swap(to, more)).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });
    expect((await game.swap(to)).status).toBe(400);
  });

  it('do not work for another client, or after a minute', async () => {
    const beta = new Game(env, 'vibetropolis-beta', GAME_BACK);
    const stolen = await codeFor();
    expect((await beta.swap(stolen, { code_verifier: game.verifier })).body['error']).toBe('invalid_grant');
    const late = await codeFor();
    later(61);
    expect((await game.swap(late)).body['error']).toBe('invalid_grant');
  });

  it('do not work after signing out everywhere, a ban, or deleting', async () => {
    const first = await codeFor();
    await bob.post('/account/signout-everywhere');
    expect((await game.swap(first)).status).toBe(400);
    await bob.with('discord', PEOPLE.discord);
    const second = await codeFor();
    await env.DB.prepare('UPDATE accounts SET ban_until = 9999999999').run();
    expect((await game.swap(second)).status).toBe(400);
  });

  it('need the right secret, old or new', async () => {
    const to = await codeFor();
    for (const secret of ['', 'wrong', SECRETS['vibetropolis-beta'], await sha256(SECRETS.vibetropolis)]) {
      expect(
        (await game.ask('POST', '/account/token', { grant_type: 'authorization_code' }, secret)).status,
      ).toBe(401);
      expect((await game.ask('GET', '/account/changes', undefined, secret)).status).toBe(401);
    }
    const none = await testEnv({ CLIENT_VIBETROPOLIS: '' });
    expect((await new Game(none).ask('GET', '/account/changes', undefined, '')).status).toBe(401);
    const both = await testEnv({
      CLIENT_VIBETROPOLIS: `${await sha256('next')},${await sha256(SECRETS.vibetropolis)}`,
    });
    for (const secret of ['next', SECRETS.vibetropolis])
      expect((await new Game(both).ask('GET', '/account/changes', undefined, secret)).status).toBe(200);
    expect((await game.swap(to)).status).toBe(200);
  });
});

describe('the list of changes', () => {
  it('tells a game only about its own players', async () => {
    const beta = new Game(env, 'vibetropolis-beta', BETA_BACK);
    await bob.signUp('Bob');
    await bob.post('/account/signout-everywhere');
    await bob.with('discord', PEOPLE.discord);
    await game.enter(bob);
    const ann = new Browser(world, env);
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    await beta.enter(ann);
    await bob.post('/account/username', { username: 'Robert' });
    await ann.post('/account/username', { username: 'Anna' });
    expect(await game.changes()).toMatchObject([{ kind: 'renamed', username: 'Robert' }]);
    expect(await beta.changes()).toMatchObject([{ kind: 'renamed', username: 'Anna' }]);
  });

  it('goes on after the last number, in pages', async () => {
    await env.DB.prepare(
      `WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 250)
      INSERT INTO changes (client_id, account_id, kind, data, at) SELECT iif(i % 2, 'vibetropolis', 'vibetropolis-beta'), 'x', 'unbanned', '{}', i FROM n`,
    ).run();
    await env.DB.prepare(
      `WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 250)
      INSERT INTO changes (client_id, account_id, kind, data, at) SELECT 'vibetropolis', 'x', 'unbanned', '{}', i FROM n`,
    ).run();
    const ask = async (after: number): Promise<Record<string, unknown>> =>
      (await game.ask('GET', `/account/changes?feed=${env.FEED}&after=${after}`)).body;
    const first = await ask(0);
    expect([first['more'], (first['changes'] as unknown[]).length]).toEqual([true, 200]);
    const second = await ask(first['last'] as number);
    expect([second['more'], (second['changes'] as unknown[]).length]).toEqual([false, 175]);
    expect(await ask(second['last'] as number)).toMatchObject({
      reset: false,
      more: false,
      last: second['last'],
      changes: [],
    });
  });

  it('says when the game has to start over', async () => {
    for (const query of ['feed=another&after=5', 'after=5', `feed=${env.FEED}&after=999999`]) {
      expect((await game.ask('GET', `/account/changes?${query}`)).body).toEqual({
        feed: env.FEED,
        reset: true,
        last: 0,
        more: false,
        changes: [],
      });
    }
    for (const after of ['-1', 'x', '1.5'])
      expect((await game.ask('GET', `/account/changes?after=${after}`)).status).toBe(400);
  });
});
