import { beforeEach, describe, expect, it } from 'vitest';
import { digest, keyedHash, random, sha256 } from '../src/security/hashing';
import type { Env } from '../src/env';
import { Browser } from './support/browser';
import {
  breakCommits,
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
beforeEach(() => {
  world = new World();
  env = testEnv();
  bob = new Browser(world, env);
  game = new Game(env);
});
const codeFor = async (): Promise<string> => {
  await bob.get(game.address());
  return (await bob.post('/account/continue')).to;
};

describe('coming from a game', () => {
  it('returns a new player with a code, the state, and the issuer', async () => {
    expect((await bob.get(game.address())).to).toBe('/?game');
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
      at: expect.any(Number),
      logins: [{ provider: 'discord', id: PEOPLE.discord }],
    });
  });

  it('goes straight back after a sign-in, and asks first when already signed in', async () => {
    await bob.signUp('Bob');
    expect((await bob.get(game.address())).to).toBe('/continue');
    expect((await bob.me())['game']).toBe('Cities');
    expect((await bob.with('discord', PEOPLE.discord)).to).toContain(`${GAME_BACK}?code=`);
  });

  it('counts ways on to a game like sign-ins', async () => {
    await bob.signUp('Bob');
    await bob.with('discord', PEOPLE.discord);
    env.db.run("UPDATE counters SET count = 29 WHERE key LIKE 'enter:%'");
    expect(await codeFor()).toContain('code=');
    await bob.get(game.address());
    const { status, body, headers } = await bob.post('/account/continue');
    expect([status, body['error'], headers.get('retry-after')]).toEqual([429, 'too-often', '3600']);
    expect(count(env, 'codes')).toBe(1);
  });

  it('returns the state unchanged, whatever is in it', async () => {
    const state = 'a b&c=d/é"%20#';
    await bob.get(game.address({ state }));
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
    expect((await bob.get(game.address(more))).to).toBe('/problem?why=game');
    expect((await bob.get(`${game.address()}&redirect_uri=https://evil.example`)).to).toBe(
      '/problem?why=game',
    );
  });

  it('insists on a code with PKCE and S256', async () => {
    const wrong = [
      { code_challenge_method: 'plain' },
      { code_challenge: 'short' },
      { response_type: 'token' },
    ];
    for (const more of wrong) {
      expect(new URL((await bob.get(game.address(more))).to).searchParams.get('error')).toBe(
        'invalid_request',
      );
    }
  });
});

it('forgets a game whose return address is no longer registered', async () => {
  await bob.signUp('Bob');
  const local = 'http://127.0.0.1:3000/account/back/tgl';
  bob.env = { ...env, localGame: 'http://127.0.0.1:3000' };
  await bob.get(game.address({ redirect_uri: local }));
  expect((await bob.me())['game']).toBe('Cities');
  bob.env = env;
  expect((await bob.me())['game']).toBeNull();
  expect((await bob.post('/account/continue')).to).toBe('/');
});

describe('codes', () => {
  beforeEach(() => bob.signUp('Bob'));

  it('are stored as a hash and work once, also when used twice at the same moment', async () => {
    const to = await codeFor();
    const code = new URL(to).searchParams.get('code') ?? '';
    expect(env.db.get('SELECT hash FROM codes')).toMatchObject({ hash: sha256(code) });
    const replies = await Promise.all([1, 2, 3].map(() => game.swap(to)));
    expect(statuses(replies)).toEqual([200, 400, 400]);
    expect(count(env, 'codes')).toBe(0);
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
    const beta = new Game(env, 'cities-beta', GAME_BACK);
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
    env.db.run('UPDATE accounts SET ban_until = 9999999999');
    expect((await game.swap(second)).status).toBe(400);
    env.db.run('UPDATE accounts SET ban_until = NULL');
    const third = await codeFor();
    expect((await bob.post('/account/delete')).status).toBe(200);
    expect(count(env, 'codes')).toBe(0);
    expect((await game.swap(third)).status).toBe(400);
  });

  it('carry a seal that only the game and we can make, one for each secret', async () => {
    const [next, current] = [digest('next'), digest(SECRETS.cities)];
    bob.env = { ...env, clientHashes: { ...env.clientHashes, cities: [next, current] } };
    const query = new URL(await codeFor()).searchParams;
    const [code = '', ...seals] = (query.get('code') ?? '').split('.');
    const sealWith = (key: Buffer): string => keyedHash(key, `code:${code}:${query.get('state') ?? ''}`);
    expect(seals).toEqual([sealWith(next), sealWith(current)]);
  });

  it('bring the news along that the game has not read yet', async () => {
    await game.enter(bob);
    await bob.post('/account/username', { username: 'Robert' });
    const { body } = await game.swap(await codeFor(), { feed: env.feed, after: '0' });
    expect(body).toMatchObject({
      account: { username: 'Robert' },
      news: { reset: false, last: 1, changes: [{ seq: 1, kind: 'renamed', username: 'Robert' }] },
    });
  });

  it('need the right secret, old or new', async () => {
    const to = await codeFor();
    for (const secret of ['', 'wrong', SECRETS['cities-beta'], sha256(SECRETS.cities)]) {
      expect(
        (await game.ask('POST', '/account/token', { grant_type: 'authorization_code' }, secret)).status,
      ).toBe(401);
      expect((await game.ask('GET', '/account/changes', undefined, secret)).status).toBe(401);
    }
    const both = testEnv({
      clientHashes: { ...env.clientHashes, cities: [digest('next'), digest(SECRETS.cities)] },
    });
    for (const secret of ['next', SECRETS.cities])
      expect((await new Game(both).ask('GET', '/account/changes', undefined, secret)).status).toBe(200);
    expect((await game.swap(to)).status).toBe(200);
  });
});

it('still knows the game if the code could not be stored', async () => {
  await bob.signUp('Bob');
  await bob.get(game.address());
  const repair = breakCommits(env);
  expect((await bob.post('/account/continue')).status).toBe(503);
  repair();
  expect((await bob.post('/account/continue')).to).toContain(GAME_BACK);
});

describe('the list of changes', () => {
  it('tells a game only about its own players', async () => {
    const beta = new Game(env, 'cities-beta', BETA_BACK);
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
    env.db.run(
      `WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 250)
      INSERT INTO changes (client_id, account_id, kind, data, at) SELECT iif(i % 2, 'cities', 'cities-beta'), 'x', 'unbanned', '{}', i FROM n`,
    );
    env.db.run(
      `WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 250)
      INSERT INTO changes (client_id, account_id, kind, data, at) SELECT 'cities', 'x', 'unbanned', '{}', i FROM n`,
    );
    const ask = async (after: number): Promise<Record<string, unknown>> =>
      (await game.ask('GET', `/account/changes?feed=${env.feed}&after=${after}`)).body;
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
    for (const query of ['feed=another&after=5', 'after=5', `feed=${env.feed}&after=999999`]) {
      expect((await game.ask('GET', `/account/changes?${query}`)).body).toEqual({
        feed: env.feed,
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
