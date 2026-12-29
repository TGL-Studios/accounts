import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { Refusal } from '../http/refusal';

type Algorithm = { hash: string | null; fits: (key: KeyObject) => boolean };

const LEAST_RSA_BITS = 2048;

/** ES256, Ed25519, and RS256 by their COSE numbers: what phones, computers, and security keys make. */
const ALGORITHMS: ReadonlyMap<number, Algorithm> = new Map<number, Algorithm>([
  [-7, { hash: 'sha256', fits: (key) => key.asymmetricKeyDetails?.namedCurve === 'prime256v1' }],
  [-8, { hash: null, fits: (key) => key.asymmetricKeyType === 'ed25519' }],
  [
    -257,
    {
      hash: 'sha256',
      fits: (key) =>
        key.asymmetricKeyType === 'rsa' && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= LEAST_RSA_BITS,
    },
  ],
]);

export const ALGORITHM_NUMBERS: readonly number[] = [...ALGORITHMS.keys()];

function parse(spki: Buffer): KeyObject | undefined {
  try {
    return createPublicKey({ key: spki, format: 'der', type: 'spki' });
  } catch {
    return undefined;
  }
}

/** The kind of key has to be the one that the number says. */
export function readPublicKey(number: number, spki: Buffer): { key: KeyObject; hash: string | null } {
  const algorithm = ALGORITHMS.get(number);
  const key = parse(spki);
  if (algorithm === undefined || key === undefined || !algorithm.fits(key)) throw new Refusal('passkey');
  return { key, hash: algorithm.hash };
}

export function isSignedBy(number: number, spki: Buffer, signature: Buffer, data: Buffer): boolean {
  const { key, hash } = readPublicKey(number, spki);
  return verify(hash, data, key, signature);
}
