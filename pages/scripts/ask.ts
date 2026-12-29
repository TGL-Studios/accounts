import type { Next, Reason } from '../../shared/answers';

export type Details = Readonly<Record<string, unknown>>;

export class Refused extends Error {
  constructor(
    readonly reason: Reason,
    readonly details: Details = {},
  ) {
    super(reason);
  }
}

export const reason = (error: unknown): Reason => (error instanceof Refused ? error.reason : 'unavailable');

async function ask<Answer>(path: string, init: RequestInit): Promise<Answer> {
  const response = await fetch(`/account/${path}`, init);
  const isOurs = response.headers.get('content-type') === 'application/json';
  // The firewall and an overloaded Worker answer with a page of Cloudflare's.
  if (!isOurs) throw new Refused(response.status === 429 ? 'too-many' : 'unavailable');
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Both sides share the types of the answers.
  const answer = (await response.json()) as Answer & Details & { error: Reason };
  if (!response.ok) throw new Refused(answer.error, answer);
  return answer;
}

export const load = <Answer>(path: string): Promise<Answer> => ask(path, {});

export const send = <Answer = unknown>(path: string, body: unknown = {}): Promise<Answer> =>
  ask(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

/** Sends a change, and goes where the answer says. */
export async function sendAndGo(path: string, body?: unknown): Promise<void> {
  const { to } = await send<Next>(path, body);
  location.assign(to);
}
