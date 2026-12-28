import type { ProviderName } from '../../shared/answers';
import { now } from '../settings';
import { bytesOf, fromBase64url, toBase64url, type Bytes } from './encoding';
import { keyBytes, secretValues } from './hashing';

type ProviderFlow = { provider: ProviderName; state: string; verifier: string; nonce: string };
type PasskeyFlow = { provider: 'passkey'; challenge: string };

/** What the encrypted cookies hold. Give one a new name when its shape changes. */
export type Sealed = {
  game: { client: string; redirectUri: string; state: string; challenge: string };
  flow:
    | ((ProviderFlow | PasskeyFlow) & { purpose: 'sign-in' })
    | (ProviderFlow & { purpose: 'link' | 'confirm'; session: string })
    | (PasskeyFlow & { purpose: 'add' | 'confirm'; session: string });
  /** What somebody just proved, and the step it allows. */
  proof:
    | { step: 'create'; provider: ProviderName; outerId: string }
    | { step: 'merge'; provider: ProviderName; outerId: string; other: string; session: string }
    | { step: 'keep'; account: string }
    | { step: 'banned'; until: number; reason: string | null };
};
export type Purpose = keyof Sealed;

/** The purpose is part of the encryption, so one kind of cookie can't pass for another. */
const cipher = (iv: Bytes, purpose: Purpose): SubtleCryptoEncryptAlgorithm => ({
  name: 'AES-GCM',
  iv,
  additionalData: bytesOf(purpose),
});

const importKeys = (env: Env): Promise<CryptoKey[]> =>
  Promise.all(
    secretValues(env.COOKIE_KEY).map((key) =>
      crypto.subtle.importKey('raw', keyBytes(key), 'AES-GCM', false, ['encrypt', 'decrypt']),
    ),
  );

export async function seal<P extends Purpose>(
  env: Env,
  purpose: P,
  data: Sealed[P],
  seconds: number,
): Promise<string> {
  const [key] = await importKeys(env);
  if (key === undefined) throw new Error('COOKIE_KEY is missing.');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const content = bytesOf(JSON.stringify({ expires: now() + seconds, data }));
  return `${toBase64url(iv)}.${toBase64url(await crypto.subtle.encrypt(cipher(iv, purpose), key, content))}`;
}

export async function unseal<P extends Purpose>(
  env: Env,
  purpose: P,
  sealed: string | undefined,
): Promise<Sealed[P] | undefined> {
  const [iv, content] = (sealed ?? '').split('.').map((part) => fromBase64url(part));
  if (iv?.byteLength !== 12 || content === undefined) return undefined;
  for (const key of await importKeys(env)) {
    // oxlint-disable-next-line no-await-in-loop -- The old key is only tried when the new one doesn't fit.
    const opened = await crypto.subtle.decrypt(cipher(iv, purpose), key, content).catch(() => null);
    if (opened === null) continue;
    // Only we can have written this, so its shape is known.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const { expires, data } = JSON.parse(new TextDecoder().decode(opened)) as {
      expires: number;
      data: Sealed[P];
    };
    return expires > now() ? data : undefined;
  }
  return undefined;
}
