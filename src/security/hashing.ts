import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { fromBase64url } from './encoding';

export const random = (bytes: number): string => randomBytes(bytes).toString('base64url');

export const digest = (data: string | Uint8Array): Buffer => createHash('sha256').update(data).digest();

export const sha256 = (text: string): string => digest(text).toString('base64url');

/** Takes the same time wherever the two differ. */
export function isSame(one: string, other: string): boolean {
  const [a, b] = [Buffer.from(one), Buffer.from(other)];
  return a.byteLength === b.byteLength && timingSafeEqual(a, b);
}

/** The values of a key that is being changed, the new one first. */
export const secretValues = (secret: string): string[] =>
  secret
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value !== '');

export function keyBytes(key: string): Buffer {
  const bytes = fromBase64url(key);
  if (bytes?.byteLength !== 32) throw new Error('A key must be 32 bytes in base64url.');
  return bytes;
}

export const keyedHash = (key: string, text: string): string =>
  createHmac('sha256', keyBytes(key)).update(text).digest('base64url');
