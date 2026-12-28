import { bytesOf, fromBase64url, toBase64url, type Bytes } from './encoding';

export const random = (bytes: number): string => toBase64url(crypto.getRandomValues(new Uint8Array(bytes)));

export const digest = async (data: Bytes): Promise<Bytes> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', data));

export const sha256 = async (text: string): Promise<string> => toBase64url(await digest(bytesOf(text)));

/** Takes the same time wherever the two differ. */
export function isSame(one: string, other: string): boolean {
  const [a, b] = [bytesOf(one), bytesOf(other)];
  return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}

/** Secrets can hold a new and an old value, separated by a comma, so they can be changed without a gap. */
export const secretValues = (secret: string): string[] =>
  secret
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value !== '');

export function keyBytes(key: string): Bytes {
  const bytes = fromBase64url(key);
  if (bytes?.byteLength !== 32) throw new Error('A key must be 32 bytes in base64url.');
  return bytes;
}

export async function keyedHash(key: string, text: string): Promise<string> {
  const hmac = await crypto.subtle.importKey('raw', keyBytes(key), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return toBase64url(await crypto.subtle.sign('HMAC', hmac, bytesOf(text)));
}
