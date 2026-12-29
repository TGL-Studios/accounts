import { Refusal } from '../http/refusal';
import { sha256 } from '../security/hashing';

/** A short name for a row that the page may know, instead of the real ID. */
export const referenceTo = (account: string, kind: string, id: string): string =>
  sha256(`${account}:${kind}:${id}`).slice(0, 16);

export const SESSION_REFERENCE = 'substr(hash, 1, 16)';

export function findReferenced<Row>(
  rows: readonly Row[],
  reference: string,
  refer: (row: Row) => string,
): Row {
  const row = rows.find((one) => refer(one) === reference);
  if (row === undefined) throw new Refusal('old');
  return row;
}
