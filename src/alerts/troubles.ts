import { postAlert } from './post';

/** Since the last message. Each copy of the Worker counts for itself, so the real number can be higher. */
const counts = new Map<string, number>();

/** Posts at most about once a minute, and puts what happened in between into the next message. */
export async function reportTrouble(env: Env, kind: string): Promise<void> {
  counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const { success } = await env.LIMIT_1.limit({ key: 'alert' }).catch(() => ({ success: true }));
  if (!success) return;
  const lines = [...counts].map(([name, count]) => `${name} (at least ${count})`);
  counts.clear();
  if (lines.length > 0) await postAlert(env, lines.join(', '));
}
