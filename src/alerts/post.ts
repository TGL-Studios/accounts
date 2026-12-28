/** Posts to our private Discord channel. Never anything about a player. */
export async function postAlert(env: Env, text: string): Promise<void> {
  if (env.ALERT_WEBHOOK === '') return;
  try {
    const answer = await fetch(env.ALERT_WEBHOOK, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        content: `${new URL(env.ORIGIN).hostname}: ${text}`,
        allowed_mentions: { parse: [] },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!answer.ok) console.warn(JSON.stringify({ kind: 'alert', status: answer.status }));
  } catch (error) {
    console.warn(JSON.stringify({ kind: 'alert', status: error instanceof Error ? error.name : 'unknown' }));
  }
}
