import { Refusal } from '../http/refusal';
import { sha256 } from '../security/hashing';

/** A short name for a row that the page may know, instead of the real ID. */
export const referenceTo = async (account: string, kind: string, id: string): Promise<string> =>
  (await sha256(`${account}:${kind}:${id}`)).slice(0, 16);

export const SESSION_REFERENCE = 'substr(hash, 1, 16)';

export async function findReferenced<Row>(
  statement: D1PreparedStatement,
  reference: string,
  refer: (row: Row) => Promise<string>,
): Promise<Row> {
  const { results } = await statement.all<Row>();
  const references = await Promise.all(results.map((row) => refer(row)));
  const row = results[references.indexOf(reference)];
  if (row === undefined) throw new Refusal('old');
  return row;
}
