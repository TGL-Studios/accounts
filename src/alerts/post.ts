import type { Env } from '../env';

/** Posts to our private Discord channel. Never anything about a player. */
export async function postAlert(
  { alertWebhook, origin }: Pick<Env, 'alertWebhook' | 'origin'>,
  text: string,
): Promise<void> {
  if (alertWebhook === '') return;
  try {
    const answer = await fetch(alertWebhook, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        content: `${new URL(origin).hostname}: ${text}`,
        allowed_mentions: { parse: [] },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!answer.ok) console.warn(JSON.stringify({ kind: 'alert', status: answer.status }));
  } catch (error) {
    console.warn(JSON.stringify({ kind: 'alert', status: error instanceof Error ? error.name : 'unknown' }));
  }
}
