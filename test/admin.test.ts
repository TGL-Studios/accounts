import { beforeEach, describe, expect, it } from 'vitest';
import { Mistake } from '../admin/mistake';
import { makePlan, type Options } from '../admin/plan';
import { cleanUp } from '../src/jobs/clean-up';
import { DAY } from '../src/settings';
import { later, PEOPLE } from './support/environment';
import { Game } from './support/game';
import { newPlayers } from './support/players';

let { env, bob, ann } = newPlayers();
let game: Game;
beforeEach(async () => {
  ({ env, bob, ann } = newPlayers());
  game = new Game(env);
  await bob.signUp('Bob');
  await game.enter(bob);
});

/** Runs a command as if somebody had typed yes. */
function admin(words: string, options: Options = {}): string {
  const { says, run } = makePlan(env.db, words.split(' '), options);
  run?.();
  return says;
}
const told = async (): Promise<unknown[]> =>
  (await game.changes()).map(({ kind, until, username }) => ({ kind, until, username }));

describe('admin commands', () => {
  it('change nothing before the yes', async () => {
    for (const words of ['ban bob', 'rename bob Robert', 'block-name other'])
      expect(makePlan(env.db, words.split(' '), {}).run).toBeDefined();
    expect((await bob.me())['username']).toBe('Bob');
    expect(await told()).toEqual([]);
  });

  it('find a player without showing any provider ID', () => {
    const says = admin('find BOB');
    expect(says).toContain('Bob (');
    expect(says).toContain('discord');
    expect(says).toContain('Cities');
    expect(says).not.toContain(PEOPLE.discord);
    expect(admin('find nobody_here')).toBe('Nobody is called nobody_here.');
  });

  it('ban for some days, and end it again', async () => {
    expect(admin('ban bob', { days: '30', reason: 'Cheating' })).toContain('Cheating');
    expect((await bob.get('/account/me')).status).toBe(401);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/problem?why=banned');
    expect((await bob.get('/account/pending')).body).toMatchObject({ step: 'banned', reason: 'Cheating' });
    expect(admin('find bob')).toContain('Banned until');

    admin('unban bob');
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/');
    expect(admin('unban bob')).toBe("Bob isn't banned.");
    // The ban is over, so the list no longer says why it was.
    expect(await told()).toEqual([{ kind: 'unbanned' }]);
  });

  it('ban for good, and tell the game so', async () => {
    admin('ban bob');
    later(1000 * DAY);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/problem?why=banned');
    expect(await told()).toEqual([{ kind: 'banned', until: null }]);
    expect(admin('find bob')).toContain('Banned for good');
  });

  it('rename at any time, and let the player pick another name right away', async () => {
    await bob.post('/account/username', { username: 'Rude_Name' });
    expect((await bob.post('/account/username', { username: 'Robert' })).status).toBe(409);
    admin('rename rude_name Player_1', { 'block-old': true });
    expect((await bob.me())['username']).toBe('Player_1');
    expect((await bob.post('/account/username', { username: 'rude_name' })).body['error']).toBe('name-taken');
    expect((await bob.post('/account/username', { username: 'Robert' })).status).toBe(200);
    expect(await told()).toEqual([{ kind: 'renamed', username: 'Robert' }]);
  });

  it('do nothing if the player has changed before the yes', async () => {
    const plans = ['ban bob', 'rename bob Player_1'].map((words) => makePlan(env.db, words.split(' '), {}));
    const [ban, rename] = plans;
    await bob.post('/account/username', { username: 'Robert' });
    expect(() => rename?.run?.()).toThrow(Mistake);
    expect((await bob.me())['username']).toBe('Robert');
    env.db.run('DELETE FROM accounts');
    expect(() => ban?.run?.()).toThrow(Mistake);
  });

  it('never take a name from somebody else', async () => {
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    expect(() => admin('rename ann bob')).toThrow('bob is taken.');
    expect(() => admin('block-name bob')).toThrow('in use');
    expect(() => admin('free-name bob')).toThrow('in use');
    await bob.post('/account/username', { username: 'Robert' });
    expect(() => admin('rename ann bob')).toThrow('free-name first');
    admin('rename robert bob');
    expect((await bob.me())['username']).toBe('bob');
  });

  it('block a name for good, and free it', async () => {
    admin('block-name Rude_Name');
    later(1000 * DAY);
    await cleanUp(env);
    expect(admin('find rude_name')).toBe('rude_name is blocked.');
    admin('free-name rude_name');
    expect(admin('find rude_name')).toBe('Nobody is called rude_name.');
  });

  it.each([
    ['', {}],
    ['find', {}],
    ['find a b', {}],
    ['delete bob', {}],
    ['rename bob', {}],
    ['rename bob x', {}],
    ['rename bob Bob', {}],
    ['ban nobody_here', {}],
    ['ban bob', { days: '0' }],
    ['ban bob', { days: '1.5' }],
    ['ban bob', { days: 'ten' }],
  ])('refuse "%s" with %o', (words, options) => {
    expect(() => admin(words, options)).toThrow(Mistake);
  });
});
