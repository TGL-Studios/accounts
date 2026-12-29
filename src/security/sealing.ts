import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { ProviderName } from '../../shared/answers';
import type { Env } from '../env';
import { now } from '../settings';
import { fromBase64url, toBase64url } from './encoding';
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

const CIPHER = 'aes-256-gcm';
const IV_SIZE = 12;
const TAG_SIZE = 16;

export function seal<P extends Purpose>(env: Env, purpose: P, data: Sealed[P], seconds: number): string {
  const [key] = secretValues(env.cookieKey);
  if (key === undefined) throw new Error('The cookie key is missing.');
  const iv = randomBytes(IV_SIZE);
  // The purpose is part of the encryption, so one kind of cookie can't pass for another.
  const cipher = createCipheriv(CIPHER, keyBytes(key), iv).setAAD(Buffer.from(purpose));
  const content = JSON.stringify({ expires: now() + seconds, data });
  return toBase64url(Buffer.concat([iv, cipher.update(content), cipher.final(), cipher.getAuthTag()]));
}

function open(key: string, purpose: Purpose, sealed: Buffer): string | undefined {
  const decipher = createDecipheriv(CIPHER, keyBytes(key), sealed.subarray(0, IV_SIZE), {
    authTagLength: TAG_SIZE,
  });
  decipher.setAAD(Buffer.from(purpose)).setAuthTag(sealed.subarray(-TAG_SIZE));
  try {
    const content = decipher.update(sealed.subarray(IV_SIZE, -TAG_SIZE));
    return Buffer.concat([content, decipher.final()]).toString();
  } catch {
    return undefined;
  }
}

export function unseal<P extends Purpose>(
  env: Env,
  purpose: P,
  text: string | undefined,
): Sealed[P] | undefined {
  const sealed = fromBase64url(text ?? '');
  if (sealed === undefined || sealed.byteLength <= IV_SIZE + TAG_SIZE) return undefined;
  for (const key of secretValues(env.cookieKey)) {
    const opened = open(key, purpose, sealed);
    if (opened === undefined) continue;
    // Only we can have written this, so its shape is known.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const { expires, data } = JSON.parse(opened) as { expires: number; data: Sealed[P] };
    return expires > now() ? data : undefined;
  }
  return undefined;
}
