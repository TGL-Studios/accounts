import { nameOf } from './errors';

export type AlertPlace = { alertWebhook: string; origin: string };

const warn = (status: string | number): void => {
  console.warn(JSON.stringify({ kind: 'alert', status }));
};

export async function postAlert({ alertWebhook, origin }: AlertPlace, text: string): Promise<void> {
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
    if (!answer.ok) warn(answer.status);
  } catch (error) {
    warn(nameOf(error));
  }
}
