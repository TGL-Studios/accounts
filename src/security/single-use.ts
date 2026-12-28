import { Refusal } from '../http/refusal';
import { LASTS, now } from '../settings';
import { sha256 } from './hashing';

export async function useOnce(env: Env, answer: string): Promise<void> {
  // Kept twice as long as an answer can be valid, for clocks that differ.
  const { meta } = await env.DB.prepare(
    'INSERT INTO spent (hash, expires) VALUES (?, ?) ON CONFLICT DO NOTHING',
  )
    .bind(await sha256(answer), now() + 2 * LASTS.flow)
    .run();
  if (meta.changes === 0) throw new Refusal('old');
}
