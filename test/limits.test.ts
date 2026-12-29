import { beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { Limits } from '../src/security/limits';
import { Browser, type Reply } from './support/browser';
import { count, later, noon, PEOPLE, testEnv } from './support/environment';
import { World } from './support/world';

describe('limits', () => {
  let env: Env;
  let newBrowser: () => Browser;
  let bob: Browser;
  let ann: Browser;
  beforeEach(() => {
    env = testEnv();
    const world = new World();
    newBrowser = (): Browser => new Browser(world, env);
    [bob, ann] = [newBrowser(), newBrowser()];
  });

  it.each<[string, number, (b: Browser) => Promise<{ status: number; to: string }>]>([
    ['start', 120, (b) => b.post('/account/start', { provider: 'google', purpose: 'sign-in' })],
    ['back', 120, (b) => b.get('/account/back/google')],
    ['authorize', 240, (b) => b.get('/account/authorize')],
    ['pending', 240, (b) => b.get('/account/pending')],
    ['create', 30, (b) => b.post('/account/create', {})],
    ['keep', 30, (b) => b.post('/account/keep')],
    ['cancel', 120, (b) => b.post('/account/cancel')],
    ['passkey', 120, (b) => b.post('/account/passkey/options', { purpose: 'sign-in' })],
    ['sign-out', 120, (b) => b.post('/account/signout')],
  ])('limits %s for each address', async (_, most, send) => {
    const limited = (r: { status: number; to: string }): boolean =>
      r.status === 429 || r.to === '/problem?why=too-many';
    for (let i = 0; i < most; i++) expect(limited(await send(bob))).toBe(false);
    expect(limited(await send(bob))).toBe(true);
    expect(limited(await send(ann))).toBe(false);
  });

  it('lets an account in 30 times an hour, whatever the address, and writes nothing after that', async () => {
    await bob.signUp('Bob');
    const enter = (): Promise<Reply> => newBrowser().with('discord', PEOPLE.discord);
    for (let i = 0; i < 28; i++) expect((await enter()).to).toBe('/');
    // Two are left for three tries at once.
    const last = await Promise.all([enter(), enter(), enter()]);
    expect(last.map(({ to }) => to).toSorted((a, b) => a.localeCompare(b))).toEqual([
      '/',
      '/',
      '/problem?why=too-often',
    ]);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/problem?why=too-often');
    // The first session was the oldest of 31.
    expect(count(env, 'sessions')).toBe(30);
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    expect((await ann.with('steam', PEOPLE.steam)).to).toBe('/');

    later(3601);
    expect((await enter()).to).toBe('/');
  });

  it('limits sign-ins with one Steam account, whatever the address', async () => {
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    const enter = async (): Promise<string> => (await newBrowser().with('steam', PEOPLE.steam)).to;
    for (let i = 0; i < 9; i++) expect(await enter()).toBe('/');
    expect(await enter()).toBe('/problem?why=too-many');
    expect(count(env, 'spent')).toBe(10);
  });

  it('limits changes for each account, whatever the address', async () => {
    await bob.signUp('Bob');
    for (let i = 0; i < 10; i++) {
      bob.ip = `198.51.100.${i}`;
      expect((await bob.post('/account/username', { username: 'x' })).status).toBe(400);
    }
    expect((await bob.post('/account/username', { username: 'x' })).status).toBe(429);
  });

  it('lets a school make accounts, but not one address all of a day', async () => {
    const make = async (n: number): Promise<number> => {
      const one = newBrowser();
      one.ip = '192.0.2.1';
      await one.with('google', `5${n}`);
      return (await one.post('/account/create', { username: `Player_${n}`, human: 'human' })).status;
    };
    for (let i = 0; i < 200; i++) {
      if (i % 25 === 0) later(61);
      expect(await make(i)).toBe(200);
    }
    later(61);
    expect(await make(200)).toBe(429);
  });

  it('does not count a name that is taken as an account', async () => {
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    await bob.with('discord', PEOPLE.discord);
    for (let i = 0; i < 210; i++) {
      if (i % 25 === 0) later(61);
      expect((await bob.post('/account/create', { username: 'Ann', human: 'human' })).status).toBe(409);
    }
    await bob.with('discord', PEOPLE.discord);
    expect((await bob.post('/account/create', { username: 'Bob', human: 'human' })).status).toBe(200);
  });

  it('makes only three accounts a day with one sign-in, however often it is freed again', async () => {
    noon();
    for (let i = 0; i < 4; i++) {
      const one = newBrowser();
      expect((await one.with('discord', PEOPLE.discord)).to).toBe('/username');
      const { status } = await one.post('/account/create', { username: `Player_${i}`, human: 'human' });
      expect(status).toBe(i < 3 ? 200 : 429);
      env.db.run('DELETE FROM accounts');
    }
    expect(JSON.stringify(env.db.all('SELECT * FROM counters'))).not.toContain(PEOPLE.discord);
  });

  it('makes only 500 accounts a day for one IPv6 customer', async () => {
    noon();
    const make = async (n: number, site: string): Promise<number> => {
      const one = newBrowser();
      one.ip = `${site}:${n.toString(16)}::1`;
      await one.with('google', `7${n}`);
      return (await one.post('/account/create', { username: `Player_${n}`, human: 'human' })).status;
    };
    for (let i = 0; i < 500; i++) expect(await make(i, '2001:db8:1')).toBe(200);
    expect(await make(500, '2001:db8:1')).toBe(429);
    expect(await make(501, '2001:db8:2')).toBe(200);
  });

  it('starts over when it has to remember too many, instead of locking out new visitors', () => {
    const limits = new Limits();
    expect(limits.allows('first', 1)).toBe(true);
    expect(limits.allows('first', 1)).toBe(false);
    for (let i = 0; i < 200_000; i++) limits.allows(`key ${i}`, 1);
    expect(limits.allows('first', 1)).toBe(true);
  });

  it('ends adding and removing the same sign-in over and over', async () => {
    noon();
    await bob.signUp('Bob');
    const refs = async (): Promise<{ ref: string }[]> => (await bob.me())['logins'] as { ref: string }[];
    for (let i = 0; i < 20; i++) {
      if (i % 5 === 0) later(61);
      expect((await bob.with('google', PEOPLE.google, 'link')).to).toBe('/');
      expect((await bob.post('/account/unlink', { ref: (await refs())[1]?.ref })).status).toBe(200);
    }
    expect((await bob.with('google', PEOPLE.google, 'link')).to).toBe('/problem?why=too-many');
  });
});
