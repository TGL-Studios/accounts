import { beforeEach, describe, expect, it } from 'vitest';
import { makePlan, Mistake, type Options } from '../admin/plan';
import { cleanUp } from '../src/jobs/clean-up';
import { DAY } from '../src/settings';
import { Browser } from './support/browser';
import { later, PEOPLE, testEnv } from './support/environment';
import { Game } from './support/game';
import { World } from './support/world';

let world: World;
let env: Env;
let bob: Browser;
let ann: Browser;
let game: Game;
beforeEach(async () => {
  world = new World();
  env = await testEnv();
  bob = new Browser(world, env);
  ann = new Browser(world, env);
  game = new Game(env);
  await bob.signUp('Bob');
  await game.enter(bob);
});

/** Runs a command as if somebody had typed yes. */
async function admin(words: string, options: Options = {}): Promise<string> {
  const { says, run } = await makePlan(env.DB, words.split(' '), options);
  await run?.();
  return says;
}
const told = async (): Promise<unknown[]> =>
  (await game.changes()).map(({ kind, until, username }) => ({ kind, until, username }));

describe('admin commands', () => {
  it('change nothing before the yes', async () => {
    for (const words of ['ban bob', 'rename bob Robert', 'block-name other'])
      expect((await makePlan(env.DB, words.split(' '), {})).run).toBeDefined();
    expect((await bob.me())['username']).toBe('Bob');
    expect(await told()).toEqual([]);
  });

  it('find a player without showing any provider ID', async () => {
    const says = await admin('find BOB');
    expect(says).toContain('Bob (');
    expect(says).toContain('discord');
    expect(says).toContain('Vibetropolis');
    expect(says).not.toContain(PEOPLE.discord);
    expect(await admin('find nobody_here')).toBe('Nobody is called nobody_here.');
  });

  it('ban for some days, and end it again', async () => {
    expect(await admin('ban bob', { days: '30', reason: 'Cheating' })).toContain('Cheating');
    expect((await bob.get('/account/me')).status).toBe(401);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/problem?why=banned');
    expect((await bob.get('/account/pending')).body).toMatchObject({ step: 'banned', reason: 'Cheating' });
    expect(await admin('find bob')).toContain('Banned until');

    await admin('unban bob');
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/');
    expect(await admin('unban bob')).toBe("Bob isn't banned.");
    expect(await told()).toEqual([{ kind: 'banned', until: expect.any(Number) }, { kind: 'unbanned' }]);
  });

  it('ban for good, and tell the game so', async () => {
    await admin('ban bob');
    later(1000 * DAY);
    expect((await bob.with('discord', PEOPLE.discord)).to).toBe('/problem?why=banned');
    expect(await told()).toEqual([{ kind: 'banned', until: null }]);
    expect(await admin('find bob')).toContain('Banned for good');
  });

  it('rename at any time, and let the player pick another name right away', async () => {
    await bob.post('/account/username', { username: 'Rude_Name' });
    expect((await bob.post('/account/username', { username: 'Robert' })).status).toBe(409);
    await admin('rename rude_name Player_1', { 'block-old': true });
    expect((await bob.me())['username']).toBe('Player_1');
    expect((await bob.post('/account/username', { username: 'rude_name' })).body['error']).toBe('name-taken');
    expect((await bob.post('/account/username', { username: 'Robert' })).status).toBe(200);
    expect(await told()).toEqual(
      ['Rude_Name', 'Player_1', 'Robert'].map((username) => ({ kind: 'renamed', username })),
    );
  });

  it('never take a name from somebody else', async () => {
    await ann.signUp('Ann', 'steam', PEOPLE.steam);
    await expect(admin('rename ann bob')).rejects.toThrow('bob is taken.');
    await expect(admin('block-name bob')).rejects.toThrow('in use');
    await expect(admin('free-name bob')).rejects.toThrow('in use');
    await bob.post('/account/username', { username: 'Robert' });
    await expect(admin('rename ann bob')).rejects.toThrow('free-name first');
    await admin('rename robert bob');
    expect((await bob.me())['username']).toBe('bob');
  });

  it('block a name for good, and free it', async () => {
    await admin('block-name Rude_Name');
    later(1000 * DAY);
    await cleanUp(env);
    expect(await admin('find rude_name')).toBe('rude_name is blocked.');
    await admin('free-name rude_name');
    expect(await admin('find rude_name')).toBe('Nobody is called rude_name.');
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
  ])('refuse "%s" with %o', async (words, options) => {
    await expect(admin(words, options)).rejects.toThrow(Mistake);
  });
});
