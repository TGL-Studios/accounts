import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { ecdsaFromDer } from '../src/passkeys/der';
import { random } from '../src/security/hashing';
import { Browser, type Reply } from './support/browser';
import { count, ORIGIN, testEnv } from './support/environment';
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
    env = await testEnv();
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

  it.each<[string, Partial<Key>]>([
    ['another site', { origin: 'https://cities.tglstudios.com' }],
    ['another relying party', { host: 'tglstudios.com' }],
    ['nobody present', { flags: 0x04 }],
    ['nobody verified', { flags: 0x01 }],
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
    key.type = 'webauthn.create';
    expect(await errorFor(await good())).toBe('passkey');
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
    expect(await count('passkeys')).toBe(1);
    await env.DB.prepare("UPDATE accounts SET ban_until = 9999999999 WHERE username = 'Bob'").run();
    expect((await use(key)).to).toBe('/problem?why=banned');
  });

  it('agrees with the usual library, for good and bad signatures', async () => {
    const key = await Key.make();
    await add(key);
    for (let round = 0; round < 24; round++) {
      const phone = new Browser(world, env);
      const asked = String(await challenge(phone, 'sign-in'));
      const answer = await key.use(asked);
      if (round % 3 === 1) answer.signature = (await key.use(random(32))).signature;
      // The last bytes are the counter.
      if (round % 3 === 2) answer.authenticatorData = `${answer.authenticatorData.slice(0, -4)}AQAA`;
      const theirs = await libraryAccepts(key, answer, asked);
      const ours = (await phone.post('/account/passkey/use', answer)).status === 200;
      expect({ round, ours, theirs }).toEqual({ round, ours: round % 3 === 0, theirs: round % 3 === 0 });
    }
  });

  it('refuses broken DER', () => {
    const good = [0x30, 6, 2, 1, 5, 2, 1, 7];
    expect(ecdsaFromDer(new Uint8Array(good))[31]).toBe(5);
    for (const bad of [
      [],
      [0x30],
      [0x30, 0],
      good.slice(0, -1),
      [...good, 0],
      [0x31, 6, 2, 1, 5, 2, 1, 7],
      [0x30, 6, 3, 1, 5, 2, 1, 7],
      [0x30, 4, 2, 0, 2, 0],
    ]) {
      expect(() => ecdsaFromDer(new Uint8Array(bad))).toThrow();
    }
  });
});
