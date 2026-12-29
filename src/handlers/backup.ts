import { openAsBlob } from 'node:fs';
import { join } from 'node:path';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { listBackups, timeOf } from '../jobs/back-up';
import { isSame } from '../security/hashing';
import { limitByNetwork } from '../security/limits';

/** For the copy that is kept elsewhere. It is encrypted, and this machine can't open it either. */
export async function backup(visit: Visit): Promise<Response> {
  const { backupFolder: folder, backupToken: token } = visit.env;
  limitByNetwork(visit, 'backup', 10);
  const sent = visit.request.headers.get('authorization') ?? '';
  if (token === '' || !isSame(sent, `Bearer ${token}`)) throw new Refusal('address', 404);
  const newest = (await listBackups(folder)).at(-1);
  if (newest === undefined) throw new Refusal('unavailable', 503);
  return visit.file(await openAsBlob(join(folder, newest)), newest, timeOf(newest));
}
