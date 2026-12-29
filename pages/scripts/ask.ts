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

export const reason = (error: unknown): Reason | undefined =>
  error instanceof Refused ? error.reason : undefined;

type Reply = { response: Response; text: string };

async function reach(path: string, init: RequestInit): Promise<Reply> {
  try {
    const response = await fetch(`/account/${path}`, init);
    return { response, text: await response.text() };
  } catch {
    throw new Refused('unavailable');
  }
}

async function ask<Answer>(path: string, init: RequestInit): Promise<Answer> {
  const { response, text } = await reach(path, init);
  const isOurs = response.headers.get('content-type') === 'application/json';
  if (!isOurs) throw new Refused(response.status === 429 ? 'too-many' : 'unavailable');
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Both sides share the types of the answers.
  const answer = JSON.parse(text) as Answer & Details & { error: Reason };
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

export async function sendAndGo(path: string, body?: unknown): Promise<void> {
  const { to } = await send<Next>(path, body);
  location.assign(to);
}
