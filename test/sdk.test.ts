import { beforeEach, describe, expect, it } from 'vitest';
import { ban, unban } from '../admin/actions';
import type { Env } from '../src/env';
import { finishDeletions } from '../src/jobs/finish-deletions';
import { Browser } from './support/browser';
import { later, PEOPLE, testEnv } from './support/environment';
import { SdkGame } from './support/sdk-game';
import { World } from './support/world';

let env: Env;
let world: World;
let bob: Browser;
let game: SdkGame;
let jar: Map<string, string>;
beforeEach(async () => {
  world = new World();
  env = testEnv();
  bob = new Browser(world, env);
  game = await SdkGame.open(env, world);
  jar = new Map();
  await bob.signUp('Bob');
});

const idOf = (name: string): string =>
  env.db.get<{ id: string }>('SELECT id FROM accounts WHERE username = :name', { name })?.id ?? '';
const view = async (): Promise<unknown> => JSON.parse((await game.visit(jar, '/account')).text);
const here = async (): Promise<[number, string]> => {
  const { status, text } = await game.visit(jar, '/city');
  return [status, status === 200 ? text : ''];
};

describe('a game with our SDK and the real service', () => {
  it('signs a player in and tells the game about old accounts', async () => {
    expect(await game.signIn(jar, bob)).toBe('https://cities.tglstudios.com/city?signed=in');
    expect(await here()).toEqual([200, 'Bob']);
    expect(game.told).toEqual(['arrive Bob discord']);
    expect(game.log).toEqual([]);
  });

  it('comes back without a session when the player cancels', async () => {
    const { to } = await game.visit(jar, '/account/in?to=/city');
    await bob.get(to.slice('https://account.tglstudios.com'.length));
    const back = await bob.post('/account/cancel');
    expect((await game.visit(jar, back.to)).to).toContain('signed=cancelled');
    expect((await here())[0]).toBe(401);
  });

  it('freezes a banned player without another request to the service', async () => {
    await game.signIn(jar, bob);
    ban(env.db, idOf('Bob'), null, 'Cheating');
    await game.readChanges(env);
    game.asked.length = 0;
    expect(await view()).toMatchObject({ state: 'banned', reason: 'Cheating', until: null });
    expect((await here())[0]).toBe(403);
    expect((await game.visit(jar, '/account/in?to=/city')).to).toBe('https://cities.tglstudios.com/city');
    expect(game.asked).toEqual([]);
    expect(game.told).toContain(`disconnect ${idOf('Bob')}`);

    unban(env.db, idOf('Bob'));
    await game.readChanges(env);
    expect(await here()).toEqual([200, 'Bob']);
  });

  it('never asks the service about a made-up code', async () => {
    const { to } = await game.visit(jar, '/account/in?to=/city');
    const state = new URL(to).searchParams.get('state') ?? '';
    game.asked.length = 0;
    const query = new URLSearchParams({ code: 'made.up', state, iss: env.origin });
    const back = await game.visit(jar, `/account/back/tgl?${query.toString()}`);
    expect(back.to).toContain('signed=failed');
    expect(game.asked).toEqual([]);
  });

  it('follows a new name, and signing out everywhere', async () => {
    await game.signIn(jar, bob);
    expect((await bob.post('/account/username', { username: 'Bobby' })).status).toBe(200);
    await game.readChanges(env);
    expect(await here()).toEqual([200, 'Bobby']);
    expect((await bob.post('/account/signout-everywhere')).status).toBe(200);
    await game.readChanges(env);
    expect((await here())[0]).toBe(401);
  });

  it('follows a merge, and then a deletion', async () => {
    const old = new Browser(world, env);
    await old.signUp('Old', 'steam');
    await game.signIn(new Map(), old);
    await game.signIn(jar, bob);
    const [from, into] = [idOf('Old'), idOf('Bob')];
    expect((await bob.with('steam', PEOPLE.steam, 'link')).to).toBe('/merge');
    expect((await bob.post('/account/merge', { keep: 'mine' })).status).toBe(200);
    await game.readChanges(env);
    expect(game.told).toContain(`merge ${from} ${into}`);
    expect(await here()).toEqual([200, 'Bob']);

    expect((await bob.post('/account/delete')).status).toBe(200);
    later(8 * 86_400);
    await finishDeletions(env);
    await game.readChanges(env);
    expect(game.told).toContain(`remove ${into}`);
    expect((await here())[0]).toBe(401);
  });
});
