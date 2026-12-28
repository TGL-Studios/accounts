import { Refusal } from '../http/refusal';
import type { Bytes } from '../security/encoding';
import { ecdsaFromDer } from './der';

type Algorithm = {
  key: { name: string; namedCurve?: string; hash?: string };
  signature: { name: string; hash?: string };
  decode: (signature: Bytes) => Bytes;
};

const asIs = (signature: Bytes): Bytes => signature;

/** ES256, Ed25519, and RS256 by their COSE numbers: what phones, computers, and security keys make. */
const ALGORITHMS: ReadonlyMap<number, Algorithm> = new Map([
  [
    -7,
    {
      key: { name: 'ECDSA', namedCurve: 'P-256' },
      signature: { name: 'ECDSA', hash: 'SHA-256' },
      decode: ecdsaFromDer,
    },
  ],
  [-8, { key: { name: 'Ed25519' }, signature: { name: 'Ed25519' }, decode: asIs }],
  [
    -257,
    {
      key: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      signature: { name: 'RSASSA-PKCS1-v1_5' },
      decode: asIs,
    },
  ],
]);

export const ALGORITHM_NUMBERS: readonly number[] = [...ALGORITHMS.keys()];

function algorithmOf(number: number): Algorithm {
  const algorithm = ALGORITHMS.get(number);
  if (algorithm === undefined) throw new Refusal('passkey');
  return algorithm;
}

export async function importPublicKey(number: number, spki: Bytes): Promise<CryptoKey> {
  const { key } = algorithmOf(number);
  try {
    return await crypto.subtle.importKey('spki', spki, key, false, ['verify']);
  } catch {
    throw new Refusal('passkey');
  }
}

export async function isSignedBy(
  number: number,
  spki: Bytes,
  signature: Bytes,
  data: Bytes,
): Promise<boolean> {
  const algorithm = algorithmOf(number);
  const key = await importPublicKey(number, spki);
  return crypto.subtle.verify(algorithm.signature, key, algorithm.decode(signature), data);
}
