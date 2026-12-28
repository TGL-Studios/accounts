import { beforeEach, describe, expect, it } from 'vitest';
import { cleanUp } from '../src/jobs/clean-up';
import { finishDeletions } from '../src/jobs/finish-deletions';
import { DAY } from '../src/settings';
import { Browser } from './support/browser';
import { count, later, PEOPLE, statuses, testEnv } from './support/environment';
import { Game } from './support/game';
import { World } from './support/world';

let world: World;
let env: Env;
let bob: Browser;
let ann: Browser;
beforeEach(async () => {
  world = new World();
  env = await testEnv();
  bob = new Browser(world, env);
  ann = new Browser(world, env);
});
const refs = async (browser: Browser, list: string): Promise<string[]> =>
  ((await browser.me())[list] as { ref: string }[]).map((one) => one.ref);

describe('usernames', () => {
  it('goes to one of two people who take it at the same moment', async () => {
    const people = await Promise.all(
      [1, 2, 3, 4, 5].map(async (n) => {
        const one = new Browser(world, env);
        await one.with('discord', `${PEOPLE.discord.slice(0, -1)}${n}`);
        return one;
      }),
    );
    const replies = await Promise.all(
      people.map((one, n) =>
        one.post('/account/create', { username: n % 2 ? 'TAKEN' : 'taken', human: 'human' }),
      ),
    );
    expect(statuses(replies)).toEqual([200, 409, 409, 409, 409]);
    for (const table of ['accounts', 'names', 'logins', 'sessions'])
      expect(await count(table), table).toBe(1);
    expect((await env.DB.prepare('SELECT count FROM counters').first<{ count: number }>())?.count).toBe(1);
  });

  it('makes one account when the same sign-in is used twice at once', async () => {
    await bob.with('discord', PEOPLE.discord);
    const replies = await Promise.all(
      ['Bob_a', 'Bob_b'].map((username) => bob.post('/account/create', { username, human: 'human' })),
    );
    expect(statuses(replies)).toEqual([200, 400]);
    expect(await count('names')).toBe(1);
  });

  it.each(['ab', 'a'.repeat(21), 'two words', 'bob!', 'böb', '___', '123', 'Bob\n', ''])(
    'refuses the form of %j',
    async (username) => {
      await bob.with('discord', PEOPLE.discord);
      expect((await bob.post('/account/create', { username, human: 'human' })).status).toBe(400);
      expect(await count('accounts')).toBe(0);
    },
  );

  it('can be changed at once after signing up, then every 30 days', async () => {
    await bob.signUp('Bbo');
    expect((await bob.post('/account/username', { username: 'Bob' })).status).toBe(200);
    const soon = await bob.post('/account/username', { username: 'Bobby' });
    expect([soon.status, soon.body['error']]).toEqual([409, 'name-soon']);
    expect(await count('names')).toBe(2);
    later(30 * DAY + 1);
    expect((await bob.post('/account/username', { username: 'bob' })).status).toBe(200);
    expect((await bob.me())['username']).toBe('bob');
  });

  it('changes once when asked twice at the same moment', async () => {
    await bob.signUp('Bob');
    const replies = await Promise.all(
      ['One', 'Two'].map((username) => bob.post('/account/username', { username })),
    );
    expect(statuses(replies)).toEqual([200, 409]);
    expect(await count('names', 'held_until IS NULL')).toBe(1);
  });

  it('keeps an old name from others for 90 days, but not from its owner', async () => {
    await bob.signUp('Bob');
    await bob.post('/account/username', { username: 'Robert' });
    await ann.with('steam', PEOPLE.steam);
    const take = (): Promise<number> =>
      ann.post('/account/create', { username: 'BOB', human: 'human' }).then((r) => r.status);
    expect(await take()).toBe(409);
    later(31 * DAY);
    expect((await bob.post('/account/username', { username: 'Bob' })).status).toBe(200);
    later(31 * DAY);
    expect((await bob.post('/account/username', { username: 'Robert' })).status).toBe(200);
    later(91 * DAY);
    await ann.with('steam', PEOPLE.steam);
    expect(await take()).toBe(200);
  });
});

describe('linking', () => {
  it('needs a recent sign-in, and confirming with a linked one is enough', async () => {
    await bob.signUp('Bob');
    later(601);
    for (const [path, body] of [
      ['start', { provider: 'steam', purpose: 'link' }],
      ['unlink', { ref: 'x' }],
      ['merge', { keep: 'mine' }],
      ['delete', {}],
      ['passkey/options', { purpose: 'add' }],
      ['passkey/remove', { ref: 'x' }],
    ] as const) {
      expect((await bob.post(`/account/${path}`, body)).body['error'], path).toBe('not-fresh');
    }
    expect((await bob.with('steam', PEOPLE.steam, 'confirm')).to).toBe('/problem?why=not-yours');
    expect((await bob.with('discord', PEOPLE.discord, 'confirm')).to).toBe('/');
    expect((await bob.with('steam', PEOPLE.steam, 'link')).to).toBe('/');
    expect((await bob.me())['logins']).toMatchObject([{ provider: 'discord' }, { provider: 'steam' }]);
  });

  it('is bound to the session that asked for it', async () => {
    await bob.signUp('Bob');
    const { to } = await bob.post('/account/start', { provider: 'steam', purpose: 'link' });
    const flow = bob.jar.get('__Host-flow') ?? '';
    await ann.signUp('Ann', 'google', PEOPLE.google);
    ann.jar.set('__Host-flow', flow);
    expect((await ann.get(world.signsIn(to, PEOPLE.steam))).to).toBe('/problem?why=old');
    expect(await count('logins')).toBe(2);
  });

  it('never unlinks the last one, also not two at once', async () => {
    await bob.signUp('Bob');
    const [only] = await refs(bob, 'logins');
    expect((await bob.post('/account/unlink', { ref: only })).body['error']).toBe('last');
    await bob.with('steam', PEOPLE.steam, 'link');
    const both = await refs(bob, 'logins');
    const replies = await Promise.all(both.map((ref) => bob.post('/account/unlink', { ref })));
    expect(statuses(replies)).toEqual([200, 409]);
    expect(await count('logins')).toBe(1);
  });

  it('cannot unlink from somebody else', async () => {
    await bob.signUp('Bob');
    await bob.with('google', PEOPLE.google, 'link');
    const [ref] = await refs(bob, 'logins');
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    expect((await ann.post('/account/unlink', { ref })).body['error']).toBe('old');
    expect(await count('logins')).toBe(3);
  });
});

describe('merging', () => {
  let game: Game;
  let beta: Game;
  let ids: { bob: unknown; ann: unknown };
  beforeEach(async () => {
    game = new Game(env);
    beta = new Game(env, 'vibetropolis-beta', 'https://cities.tglstudios.com/account/back/tgl-beta');
    await bob.signUp('Bob');
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    ids = { bob: (await game.enter(bob))['account'], ann: (await beta.enter(ann))['account'] };
  });

  it('shows both names and moves everything to the one that is signed in', async () => {
    expect((await bob.with('steam', PEOPLE.steam, 'link')).to).toBe('/merge');
    expect((await bob.get('/account/pending')).body).toMatchObject({
      step: 'merge',
      mine: 'Bob',
      other: 'Ann',
    });
    expect((await bob.post('/account/merge', { keep: 'other' })).to).toBe('/');
    expect(await bob.me()).toMatchObject({
      username: 'Ann',
      logins: [{ provider: 'discord' }, { provider: 'steam' }],
      games: ['Vibetropolis', 'Vibetropolis Beta'],
    });
    expect((await ann.get('/account/me')).status).toBe(401);
    const { id: mine } = ids.bob as { id: string };
    const { id: theirs } = ids.ann as { id: string };
    expect(await game.changes()).toMatchObject([{ kind: 'renamed', account: mine, username: 'Ann' }]);
    expect(await beta.changes()).toMatchObject([
      { kind: 'merged', account: theirs, into: mine, username: 'Ann' },
    ]);
    expect(
      await env.DB.prepare("SELECT account_id, held_until FROM names WHERE key = 'bob'").first(),
    ).toMatchObject({ account_id: mine, held_until: expect.any(Number) });
    expect(await count('accounts')).toBe(1);
  });

  it('happens once when asked twice', async () => {
    await bob.with('steam', PEOPLE.steam, 'link');
    const replies = await Promise.all([1, 2].map(() => bob.post('/account/merge', { keep: 'mine' })));
    expect(replies.map((r) => r.status).filter((s) => s === 200)).toHaveLength(1);
    expect(await count('changes', "kind = 'merged'")).toBe(1);
  });

  it("refuses without a proof, with somebody else's, and after the sign-in moved away", async () => {
    expect((await bob.post('/account/merge', { keep: 'mine' })).body['error']).toBe('old');
    await bob.with('steam', PEOPLE.steam, 'link');
    const eve = new Browser(world, env);
    await eve.signUp('Eve', 'google', PEOPLE.google);
    eve.jar.set('__Host-proof', bob.jar.get('__Host-proof') ?? '');
    expect((await eve.post('/account/merge', { keep: 'mine' })).body['error']).toBe('old');
    await env.DB.prepare("DELETE FROM logins WHERE provider = 'steam'").run();
    expect((await bob.post('/account/merge', { keep: 'mine' })).body['error']).toBe('old');
    expect(await count('accounts')).toBe(3);
  });

  it.each(['ban_until', 'delete_at'])(
    'refuses an account with %s set, before and after the proof',
    async (column) => {
      const set = (value: string): Promise<unknown> =>
        env.DB.prepare(`UPDATE accounts SET ${column} = ${value} WHERE username = 'Ann'`).run();
      await set('9999999999');
      expect((await bob.with('steam', PEOPLE.steam, 'link')).to).toBe('/problem?why=taken');
      await set('NULL');
      await bob.with('steam', PEOPLE.steam, 'link');
      await set('9999999999');
      expect((await bob.post('/account/merge', { keep: 'mine' })).status).toBe(409);
      expect(await count('accounts')).toBe(2);
    },
  );
});

describe('deleting', () => {
  it('signs out at once, can be taken back for 7 days, and then is final everywhere', async () => {
    const game = new Game(env);
    await bob.signUp('Bob');
    const { id } = (await game.enter(bob))['account'] as { id: string };
    await bob.post('/account/delete');
    expect((await bob.get('/account/me')).status).toBe(401);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/keep');
    expect((await bob.get('/account/pending')).body).toMatchObject({ step: 'keep', username: 'Bob' });
    expect(await count('sessions')).toBe(0);
    await finishDeletions(env);
    await bob.post('/account/keep');
    expect((await bob.me())['username']).toBe('Bob');

    await bob.post('/account/username', { username: 'Robert' });
    await bob.post('/account/delete');
    later(7 * DAY + 1);
    expect(await finishDeletions(env)).toBe(1);
    for (const table of ['accounts', 'logins', 'sessions', 'account_clients'])
      expect(await count(table), table).toBe(0);
    const told = await game.changes();
    expect(told.map((c) => c['kind'])).toEqual(['signed_out', 'signed_out', 'deleted']);
    expect(told.every((c) => c['account'] === id)).toBe(true);
    expect(JSON.stringify(told)).not.toContain('Robert');
    expect(await count('names', 'held_until IS NOT NULL')).toBe(2);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/username');
  });

  it('does not end a ban', async () => {
    await bob.signUp('Bob');
    await bob.post('/account/delete');
    await env.DB.prepare("UPDATE accounts SET ban_until = ?, ban_reason = 'Cheating'")
      .bind(Math.floor(Date.now() / 1000) + 60 * DAY)
      .run();
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/problem?why=banned');
    expect((await bob.get('/account/pending')).body).toMatchObject({ step: 'banned', reason: 'Cheating' });
    later(7 * DAY + 1);
    await finishDeletions(env);
    expect(JSON.stringify((await env.DB.prepare('SELECT * FROM barred').all()).results)).not.toContain(
      PEOPLE.discord,
    );
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/problem?why=banned');
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    expect((await ann.with('discord', PEOPLE.discord, 'link')).to).toBe('/problem?why=taken');
    const rotated = new Browser(world, {
      ...env,
      BAR_KEY: `DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDA,${env.BAR_KEY}`,
    });
    expect((await rotated.with('discord', PEOPLE.discord)).to).toBe('/problem?why=banned');
    later(60 * DAY);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/username');
  });

  it('cleans up only what has expired', async () => {
    await bob.signUp('Bob');
    await bob.post('/account/username', { username: 'Robert' });
    await cleanUp(env);
    expect([await count('sessions'), await count('names')]).toEqual([1, 2]);
    later(91 * DAY);
    await cleanUp(env);
    expect([
      await count('sessions'),
      await count('names'),
      await count('accounts'),
      await count('counters'),
    ]).toEqual([0, 1, 1, 0]);
  });
});

describe('sessions and limits', () => {
  it('ends one device or all of them', async () => {
    await bob.signUp('Bob');
    const phone = new Browser(world, env);
    phone.agent =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.2 Mobile/15E148 Safari/604.1';
    await phone.with('discord', PEOPLE.discord);
    const list = (await bob.me())['sessions'] as { ref: string; device: string; here: boolean }[];
    expect(list.map((s) => s.device).toSorted((a, b) => a.localeCompare(b))).toEqual([
      'Chrome on Mac',
      'Safari on iPhone',
    ]);
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    await ann.post('/account/sessions/end', { ref: list.find((s) => !s.here)?.ref });
    expect((await phone.get('/account/me')).status).toBe(200);
    await bob.post('/account/sessions/end', { ref: list.find((s) => !s.here)?.ref });
    expect((await phone.get('/account/me')).status).toBe(401);
    await phone.with('discord', PEOPLE.discord);
    await bob.post('/account/signout-everywhere');
    expect([
      (await bob.get('/account/me')).status,
      (await phone.get('/account/me')).status,
      (await ann.get('/account/me')).status,
    ]).toEqual([401, 401, 200]);
  });

  it('refuses a new account without the bot check, or over the daily cap', async () => {
    await bob.with('discord', PEOPLE.discord);
    expect((await bob.post('/account/create', { username: 'Bob', human: 'bot' })).body['error']).toBe(
      'human',
    );
    expect((await bob.post('/account/create', { username: 'Bob' })).body['error']).toBe('human');
    world.down.add('challenges.cloudflare.com');
    expect((await bob.post('/account/create', { username: 'Bob', human: 'human' })).body['error']).toBe(
      'unavailable',
    );
    world.down.clear();
    const full = { ...env, NEW_ACCOUNTS_A_DAY: 1 };
    bob.env = full;
    expect((await bob.post('/account/create', { username: 'Bob', human: 'human' })).status).toBe(200);
    ann.env = full;
    await ann.with('steam', PEOPLE.steam);
    expect((await ann.post('/account/create', { username: 'Ann', human: 'human' })).body['error']).toBe(
      'full',
    );
    expect(await count('names')).toBe(1);
    await new Browser(world, full).with('discord', PEOPLE.discord);
    expect(await count('sessions')).toBe(2);
  });

  it.each<[string, number, (b: Browser) => Promise<{ status: number; to: string }>]>([
    ['start', 30, (b) => b.post('/account/start', { provider: 'google', purpose: 'sign-in' })],
    ['back', 30, (b) => b.get('/account/back/google')],
    ['authorize', 60, (b) => b.get('/account/authorize')],
    ['pending', 60, (b) => b.get('/account/pending')],
    ['create', 10, (b) => b.post('/account/create', {})],
    ['keep', 10, (b) => b.post('/account/keep')],
    ['cancel', 30, (b) => b.post('/account/cancel')],
    ['passkey', 30, (b) => b.post('/account/passkey/options', { purpose: 'sign-in' })],
    ['sign-out', 30, (b) => b.post('/account/signout')],
  ])('limits %s for each address', async (_, most, send) => {
    const limited = (r: { status: number; to: string }): boolean =>
      r.status === 429 || r.to === '/problem?why=too-many';
    for (let i = 0; i < most; i++) expect(limited(await send(bob))).toBe(false);
    expect(limited(await send(bob))).toBe(true);
    expect(limited(await send(ann))).toBe(false);
  });

  it('links at most 10 sign-ins to one account', async () => {
    await bob.signUp('Bob');
    for (let i = 0; i < 9; i++) expect((await bob.with('google', `10${i}`, 'link')).to).toBe('/');
    expect((await bob.with('google', '109', 'link')).to).toBe('/problem?why=too-many');
    expect(await count('logins')).toBe(10);
  });

  it('limits changes for each account, whatever the address', async () => {
    await bob.signUp('Bob');
    for (let i = 0; i < 10; i++) {
      bob.ip = `198.51.100.${i}`;
      expect((await bob.post('/account/username', { username: 'x' })).status).toBe(400);
    }
    expect((await bob.post('/account/username', { username: 'x' })).status).toBe(429);
  });

  it('lets people in when the limiter itself is broken', async () => {
    bob.env = {
      ...env,
      LIMIT_30: { limit: () => Promise.reject(new Error('down')) },
    };
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/username');
  });
});
