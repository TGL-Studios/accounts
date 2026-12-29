import { beforeEach, describe, expect, it } from 'vitest';
import { ban, unban } from '../admin/actions';
import { barSignIn } from '../src/accounts/bans';
import { cleanUp } from '../src/jobs/clean-up';
import { finishDeletions } from '../src/jobs/finish-deletions';
import { DAY, now } from '../src/settings';
import { Browser } from './support/browser';
import { breakCommits, count, later, PEOPLE } from './support/environment';
import { Game } from './support/game';
import { newPlayers } from './support/players';

describe('deleting', () => {
  let { world, env, bob, ann } = newPlayers();
  beforeEach(() => {
    ({ world, env, bob, ann } = newPlayers());
  });

  it('signs out at once, can be taken back for 7 days, and then is final everywhere', async () => {
    const game = new Game(env);
    await bob.signUp('Bob');
    const { id } = (await game.enter(bob))['account'] as { id: string };
    await bob.post('/account/delete');
    expect((await bob.get('/account/me')).status).toBe(401);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/keep');
    expect((await bob.get('/account/pending')).body).toMatchObject({ step: 'keep', username: 'Bob' });
    expect(count(env, 'sessions')).toBe(0);
    await finishDeletions(env);
    await bob.post('/account/keep');
    expect((await bob.me())['username']).toBe('Bob');

    await bob.post('/account/username', { username: 'Robert' });
    await bob.post('/account/delete');
    later(7 * DAY + 1);
    expect(await finishDeletions(env)).toBe(1);
    for (const table of ['accounts', 'logins', 'sessions', 'account_clients'])
      expect(count(env, table), table).toBe(0);
    const told = await game.changes();
    expect(told.map((c) => c['kind'])).toEqual(['deleted']);
    expect(told.every((c) => c['account'] === id)).toBe(true);
    expect(JSON.stringify(told)).not.toContain('Robert');
    expect(count(env, 'names', 'held_until IS NOT NULL')).toBe(2);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/username');
  });

  it('leaves no old name and no reason of a ban behind, also of accounts that were merged into it', async () => {
    const cam = new Browser(world, env);
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    await bob.signUp('Bob');
    await cam.signUp('Cam', 'google', PEOPLE.google);
    for (const one of [ann, bob, cam]) await new Game(env).enter(one);
    await ann.post('/account/username', { username: 'Real_Surname' });
    const { id = '' } =
      env.db.get<{ id: string }>("SELECT id FROM accounts WHERE username LIKE 'Real%'") ?? {};
    ban(env.db, id, null, 'Shameful');
    unban(env.db, id);
    await bob.with('steam', PEOPLE.steam, 'link');
    expect((await bob.post('/account/merge', { keep: 'mine' })).status).toBe(200);
    await cam.with('discord', PEOPLE.discord, 'link');
    expect((await cam.post('/account/merge', { keep: 'mine' })).status).toBe(200);
    const stored = (): string => JSON.stringify(env.db.all('SELECT * FROM changes'));
    expect(stored()).not.toMatch(/Real_Surname|Shameful|Bob/u);
    await cam.post('/account/username', { username: 'Camille' });
    expect(stored()).not.toMatch(/Cam\W/u);

    await cam.post('/account/delete');
    later(7 * DAY + 1);
    await finishDeletions(env);
    expect(stored()).not.toContain('Camille');
    expect((await new Game(env).changes()).map((change) => change['kind'])).toEqual([
      'merged',
      'merged',
      'deleted',
    ]);
  });

  it('finds what was merged into an account without reading the whole list', () => {
    const plan = env.db.all<{ detail: string }>(
      `EXPLAIN QUERY PLAN UPDATE changes SET data = '{}'
       WHERE kind = 'merged' AND json_extract(data, '$.into') = 'x'`,
    );
    expect(plan.map(({ detail }) => detail).join()).toContain('USING INDEX changes_into');
  });

  it('notices a ban, or a player who came back, while other accounts are being deleted', async () => {
    await bob.signUp('Bob');
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    env.db.run('UPDATE accounts SET delete_at = 1');
    const ids = env.db.all<{ id: string; username: string }>('SELECT id, username FROM accounts ORDER BY id');
    const job = finishDeletions(env);
    // The first one is gone by now, and the second one is next.
    const [, second] = ids;
    env.db.run('UPDATE accounts SET ban_until = :until WHERE id = :id', {
      id: second?.id ?? '',
      until: now() + DAY,
    });
    await job;
    expect([count(env, 'accounts'), count(env, 'barred')]).toEqual([0, 1]);
  });

  it('can be taken back a little too late, but not by a banned player', async () => {
    await bob.signUp('Bob');
    await bob.post('/account/delete');
    later(7 * DAY + 1);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/keep');
    env.db.run('UPDATE accounts SET ban_until = 9999999999');
    expect((await bob.post('/account/keep')).body['error']).toBe('old');
    env.db.run('UPDATE accounts SET ban_until = NULL');
    const copy = new Map(bob.jar);
    expect((await bob.post('/account/keep')).to).toBe('/');
    // The same proof again must not be another way to sign in.
    for (const [name, value] of copy) ann.jar.set(name, value);
    expect((await ann.post('/account/keep')).body['error']).toBe('old');
  });

  it.each(['delete', 'signout-everywhere'])(
    'keeps the player signed in if %s cannot be stored',
    async (path) => {
      await bob.signUp('Bob');
      const before = new Map(bob.jar);
      const repair = breakCommits(env);
      expect((await bob.post(`/account/${path}`)).status).toBe(503);
      repair();
      expect(bob.jar).toEqual(before);
      expect((await bob.me())['username']).toBe('Bob');
    },
  );

  it('does not end a ban', async () => {
    await bob.signUp('Bob');
    await bob.post('/account/delete');
    env.db.run("UPDATE accounts SET ban_until = :until, ban_reason = 'Cheating'", {
      until: now() + 60 * DAY,
    });
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/problem?why=banned');
    expect((await bob.get('/account/pending')).body).toMatchObject({ step: 'banned', reason: 'Cheating' });
    later(7 * DAY + 1);
    await finishDeletions(env);
    expect(JSON.stringify(env.db.all('SELECT * FROM barred'))).not.toContain(PEOPLE.discord);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/problem?why=banned');
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    expect((await ann.with('discord', PEOPLE.discord, 'link')).to).toBe('/problem?why=taken');
    const rotated = new Browser(world, {
      ...env,
      barKey: `DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDA,${env.barKey}`,
    });
    expect((await rotated.with('discord', PEOPLE.discord)).to).toBe('/problem?why=banned');
    later(60 * DAY);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/username');
  });

  it('makes no new account for somebody whose ban begins while they pick a name', async () => {
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/username');
    barSignIn(env, 'discord', PEOPLE.discord, { until: now() + DAY, reason: null });
    const { body } = await bob.post('/account/create', { username: 'Bob', human: 'human' });
    expect([body['error'], count(env, 'accounts')]).toEqual(['old', 0]);
  });

  it('cleans up only what has expired', async () => {
    await bob.signUp('Bob');
    await bob.post('/account/username', { username: 'Robert' });
    await cleanUp(env);
    expect([count(env, 'sessions'), count(env, 'names')]).toEqual([1, 2]);
    later(91 * DAY);
    await cleanUp(env);
    expect([
      count(env, 'sessions'),
      count(env, 'names'),
      count(env, 'accounts'),
      count(env, 'counters'),
    ]).toEqual([0, 1, 1, 0]);
  });
});
