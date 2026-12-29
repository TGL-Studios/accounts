import { generateKeyPairSync } from 'node:crypto';
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { random } from '../src/security/hashing';
import type { Env } from '../src/env';
import { Browser, type Reply } from './support/browser';
import { count, ORIGIN, PEOPLE, testEnv } from './support/environment';
import { Key } from './support/key';
import { World } from './support/world';

type KeyUse = Awaited<ReturnType<Key['use']>>;

async function libraryAccepts(key: Key, use: KeyUse, expectedChallenge: string): Promise<boolean> {
  const { clientData: clientDataJSON, authenticatorData, signature } = use;
  try {
    const { verified } = await verifyAuthenticationResponse({
      response: {
        id: key.id,
        rawId: key.id,
        type: 'public-key',
        clientExtensionResults: {},
        response: { clientDataJSON, authenticatorData, signature },
      },
      expectedChallenge,
      expectedOrigin: ORIGIN,
      expectedRPID: new URL(ORIGIN).hostname,
      requireUserVerification: true,
      credential: { id: key.id, publicKey: await key.cose(), counter: 0 },
    });
    return verified;
  } catch {
    return false;
  }
}

describe('passkeys', () => {
  let world: World;
  let env: Env;
  let bob: Browser;
  beforeEach(async () => {
    world = new World();
    env = testEnv();
    bob = new Browser(world, env);
    await bob.signUp('Bob');
  });
  const challenge = async (browser: Browser, purpose: string): Promise<unknown> =>
    (await browser.post('/account/passkey/options', { purpose })).body['challenge'];
  const add = async (key: Key, browser = bob): Promise<number> =>
    (await browser.post('/account/passkey/add', await key.create(await challenge(browser, 'add')))).status;
  const use = async (key: Key, browser = new Browser(world, env), purpose = 'sign-in'): Promise<Reply> =>
    browser.post('/account/passkey/use', await key.use(await challenge(browser, purpose)));

  it.each(['es256', 'ed25519', 'rs256'] as const)('adds one with %s and signs in with it', async (kind) => {
    const key = await Key.make(kind);
    expect(await add(key)).toBe(200);
    expect((await bob.me())['passkeys']).toMatchObject([{ device: 'Chrome on Mac' }]);
    const phone = new Browser(world, env);
    expect((await use(key, phone)).to).toBe('/');
    expect((await phone.me())['username']).toBe('Bob');
  });

  it('counts entries with one, and writes nothing once they are used up', async () => {
    const key = await Key.make();
    await add(key);
    expect((await use(key)).to).toBe('/');
    env.db.run("UPDATE counters SET count = 30 WHERE key LIKE 'enter:%'");
    const before = [count(env, 'spent'), count(env, 'sessions')];
    expect((await use(key)).body['error']).toBe('too-often');
    expect((await use(key, bob, 'confirm')).body['error']).toBe('too-often');
    expect([count(env, 'spent'), count(env, 'sessions')]).toEqual(before);
  });

  it.each<[string, Partial<Key>]>([
    ['another site', { origin: 'https://cities.tglstudios.com' }],
    ['another relying party', { host: 'tglstudios.com' }],
    ['nobody present', { flags: 0x04 }],
    ['nobody verified', { flags: 0x01 }],
    ['a frame on another site', { more: { crossOrigin: true } }],
  ])('refuses %s when adding and using', async (_, change) => {
    const bad = await Key.make();
    Object.assign(bad, change);
    expect(await add(bad)).toBe(400);
    const key = await Key.make();
    await add(key);
    Object.assign(key, change);
    expect((await use(key)).body['error']).toBe('passkey');
  });

  it('refuses another challenge, another key, another kind, and a changed signature', async () => {
    const key = await Key.make();
    await add(key);
    const phone = new Browser(world, env);
    const good = async (): Promise<KeyUse> => key.use(await challenge(phone, 'sign-in'));
    const errorFor = async (sent: KeyUse): Promise<unknown> =>
      (await phone.post('/account/passkey/use', sent)).body['error'];

    await challenge(phone, 'sign-in');
    expect(await errorFor(await key.use(random(32)))).toBe('passkey');
    expect(await errorFor({ ...(await good()), id: random(20) })).toBe('passkey');
    const { signature, ...rest } = await good();
    expect(await errorFor({ ...rest, signature: `${signature.slice(0, -6)}AAAAAA` })).toBe('passkey');
    const other = await Key.make();
    const forged = await other.use(await challenge(phone, 'sign-in'));
    expect(await errorFor({ ...forged, id: key.id })).toBe('passkey');
    expect(await errorFor({ ...(await good()), authenticatorData: 'AAAA' })).toBe('passkey');
    key.type = 'webauthn.create';
    expect(await errorFor(await good())).toBe('passkey');
  });

  it('refuses a key that is not of the kind it claims to be', async () => {
    const key = await Key.make('ed25519');
    const made = await key.create(await challenge(bob, 'add'));
    for (const algorithm of [-7, -257, -8.5, 0])
      expect((await bob.post('/account/passkey/add', { ...made, algorithm })).status).toBe(400);
    expect(count(env, 'passkeys')).toBe(0);
  });

  it('refuses an answer without a new key, with another ID, and with a short RSA key', async () => {
    const send = async (made: Record<string, unknown>): Promise<unknown> =>
      (await bob.post('/account/passkey/add', made)).body['error'];
    const empty = await Key.make();
    empty.holdsNewKey = false;
    expect(await send(await empty.create(await challenge(bob, 'add')))).toBe('passkey');
    const key = await Key.make();
    expect(await send({ ...(await key.create(await challenge(bob, 'add'))), id: random(20) })).toBe(
      'passkey',
    );
    const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 1024 });
    const short = {
      algorithm: -257,
      publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'),
    };
    expect(await send({ ...(await key.create(await challenge(bob, 'add'))), ...short })).toBe('passkey');
    expect(count(env, 'passkeys')).toBe(0);
  });

  it('takes a challenge only for what it was made for, and only in the session that asked', async () => {
    const key = await Key.make();
    const errorOf = async (path: string, body: unknown): Promise<unknown> =>
      (await bob.post(`/account/passkey/${path}`, body)).body['error'];
    expect(await errorOf('add', await key.create(await challenge(bob, 'sign-in')))).toBe('old');
    await add(key);
    expect(await errorOf('use', await key.use(await challenge(bob, 'add')))).toBe('old');

    const other = await Key.make();
    const toAdd = await other.create(await challenge(bob, 'add'));
    const flow = bob.jar.get('__Host-flow') ?? '';
    await bob.with('discord', PEOPLE.discord);
    bob.jar.set('__Host-flow', flow);
    expect(await errorOf('add', toAdd)).toBe('old');
    const toConfirm = await key.use(await challenge(bob, 'confirm'));
    const secondFlow = bob.jar.get('__Host-flow') ?? '';
    await bob.with('discord', PEOPLE.discord);
    bob.jar.set('__Host-flow', secondFlow);
    expect(await errorOf('use', toConfirm)).toBe('old');
    expect(count(env, 'passkeys')).toBe(1);
  });

  it('is only added soon after signing in', async () => {
    const key = await Key.make();
    const made = await key.create(await challenge(bob, 'add'));
    env.db.run('UPDATE sessions SET fresh_at = 0');
    expect((await bob.post('/account/passkey/add', made)).body['error']).toBe('not-fresh');
    expect((await bob.post('/account/passkey/options', { purpose: 'add' })).body['error']).toBe('not-fresh');
  });

  it('works once for each challenge', async () => {
    const key = await Key.make();
    await add(key);
    const phone = new Browser(world, env);
    const answer = await key.use(await challenge(phone, 'sign-in'));
    const thief = new Browser(world, env);
    for (const [name, value] of phone.jar) thief.jar.set(name, value);
    expect((await phone.post('/account/passkey/use', answer)).status).toBe(200);
    expect((await thief.post('/account/passkey/use', answer)).body['error']).toBe('old');
  });

  it('notices a copied security key', async () => {
    const key = await Key.make();
    key.counter = 5;
    await add(key);
    key.counter = 6;
    expect((await use(key)).status).toBe(200);
    expect((await use(key)).status).toBe(400);
  });

  it('confirms only its own account, cannot be taken over, and never counts as the last sign-in', async () => {
    const key = await Key.make();
    await add(key);
    const [login] = (await bob.me())['logins'] as { ref: string }[];
    expect((await bob.post('/account/unlink', { ref: login?.ref })).body['error']).toBe('last');
    const ann = new Browser(world, env);
    await ann.signUp('Ann', 'steam');
    expect((await use(key, ann, 'confirm')).body['error']).toBe('not-yours');
    expect(await add(key, ann)).toBe(400);
    expect(count(env, 'passkeys')).toBe(1);
    env.db.run("UPDATE accounts SET ban_until = 9999999999 WHERE username = 'Bob'");
    const before = env.db.all('SELECT * FROM spent');
    expect((await use(key)).to).toBe('/problem?why=banned');
    expect(env.db.all('SELECT * FROM spent')).toEqual(before);
  });

  it('agrees with the usual library, for good and bad signatures', async () => {
    const key = await Key.make();
    await add(key);
    for (let round = 0; round < 24; round++) {
      const phone = new Browser(world, env);
      const asked = String(await challenge(phone, 'sign-in'));
      const answer = await key.use(asked);
      if (round % 3 === 1) answer.signature = (await key.use(random(32))).signature;
      if (round % 3 === 2) answer.authenticatorData = `${answer.authenticatorData.slice(0, -4)}AQAA`;
      const theirs = await libraryAccepts(key, answer, asked);
      const ours = (await phone.post('/account/passkey/use', answer)).status === 200;
      expect({ round, ours, theirs }).toEqual({ round, ours: round % 3 === 0, theirs: round % 3 === 0 });
    }
  });
});
