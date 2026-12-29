import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { fromBase64url } from './encoding';

export type Key = Buffer;
export type Keys = readonly [newest: Key, ...older: Key[]];

const KEY_BYTES = 32;

export const random = (bytes: number): string => randomBytes(bytes).toString('base64url');

export const digest = (data: string | Uint8Array): Buffer => createHash('sha256').update(data).digest();

export const sha256 = (text: string): string => digest(text).toString('base64url');

export const keyedHash = (key: Key, text: string): string =>
  createHmac('sha256', key).update(text).digest('base64url');

export const isSame = (one: string, other: string): boolean => timingSafeEqual(digest(one), digest(other));

function parseKey(text: string): Key {
  const key = fromBase64url(text);
  if (key?.byteLength !== KEY_BYTES) throw new Error('A key must be 32 bytes in base64url.');
  return key;
}

export function parseKeys(text: string): Keys {
  const [newest = '', ...older] = text.split(',');
  return [parseKey(newest), ...older.map((key) => parseKey(key))];
}
