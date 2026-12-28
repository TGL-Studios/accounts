import { Refusal } from '../http/refusal';
import { NEVER, NOT_ALONE, RESERVED } from './reserved-words';

const DIGITS_AS_LETTERS: Readonly<Record<string, string>> = {
  '0': 'o',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '6': 'g',
  '7': 't',
  '8': 'b',
  '9': 'g',
};

const REFUSED_AS_A_WORD = new Set([...RESERVED, ...NOT_ALONE]);
const squeeze = (text: string): string => text.replaceAll(/(.)\1+/gu, '$1');
const NEVER_SQUEEZED = NEVER.map((word) => squeeze(word));

export const usernameKey = (username: string): string => username.toLowerCase();

/** How a name could be read: as it is, and with digits as letters, where 1 can be an "i" or an "l". */
function readingsOf(username: string): string[] {
  const plain = usernameKey(username);
  const read = plain.replaceAll(/[03-9]/gu, (digit) => DIGITS_AS_LETTERS[digit] ?? digit);
  return [plain, read.replaceAll('1', 'i'), read.replaceAll('1', 'l')];
}

function isBad(reading: string): boolean {
  const joined = reading.replaceAll('_', '');
  const isStretched = /(.)\1\1/u.test(joined);
  return (
    [joined, ...reading.split('_')].some((word) => REFUSED_AS_A_WORD.has(word)) ||
    NEVER.some((word) => joined.includes(word)) ||
    (isStretched && NEVER_SQUEEZED.some((word) => squeeze(joined).includes(word)))
  );
}

export const isBadUsername = (username: string): boolean =>
  readingsOf(username).some((reading) => isBad(reading));

export const hasGoodForm = (username: string): boolean =>
  /^[A-Za-z0-9_]{3,20}$/u.test(username) && /[A-Za-z]/u.test(username);

export function checkUsername(username: string): void {
  if (!hasGoodForm(username)) throw new Refusal('name-form');
  if (isBadUsername(username)) throw new Refusal('name-bad');
}
