import { Refusal } from '../http/refusal';
import type { Bytes } from '../security/encoding';

const SEQUENCE = 0x30;
const INTEGER = 0x02;
const NUMBER_SIZE = 32;

function readNumber(der: Bytes, start: number): { number: Bytes; end: number } {
  const length = der[start + 1] ?? 0;
  const end = start + 2 + length;
  const digits = der.slice(start + 2, end);
  const leadingZeros = digits.findIndex((byte) => byte !== 0);
  const significant = leadingZeros === -1 ? new Uint8Array() : digits.slice(leadingZeros);
  const isWhole = der[start] === INTEGER && length > 0 && digits.byteLength === length;
  if (!isWhole || significant.byteLength > NUMBER_SIZE) throw new Refusal('passkey');
  const number = new Uint8Array(NUMBER_SIZE);
  number.set(significant, NUMBER_SIZE - significant.byteLength);
  return { number, end };
}

/** Passkeys write an ECDSA signature as DER. WebCrypto wants its two numbers with 32 bytes each. */
export function ecdsaFromDer(der: Bytes): Bytes {
  if (der[0] !== SEQUENCE || der[1] !== der.byteLength - 2) throw new Refusal('passkey');
  const r = readNumber(der, 2);
  const s = readNumber(der, r.end);
  if (s.end !== der.byteLength) throw new Refusal('passkey');
  return new Uint8Array([...r.number, ...s.number]);
}
