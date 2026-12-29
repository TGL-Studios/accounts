import type { Database } from '../database';
import { Refusal } from '../http/refusal';
import { LASTS, now } from '../settings';
import { sha256 } from './hashing';

export function useOnce(db: Database, answer: string): void {
  const isNew = db.run('INSERT INTO spent (hash, expires) VALUES (:hash, :expires) ON CONFLICT DO NOTHING', {
    hash: sha256(answer),
    expires: now() + 2 * LASTS.flow,
  });
  if (isNew === 0) throw new Refusal('old');
}
