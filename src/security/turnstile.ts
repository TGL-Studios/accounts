import { parseObject } from '../http/json';
import { Refusal } from '../http/refusal';

const CHECK = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const LONGEST_TOKEN = 2048;

export async function requireHuman(env: Env, token: unknown): Promise<void> {
  if (env.TURNSTILE !== 'on') return;
  if (typeof token !== 'string' || token.length > LONGEST_TOKEN) throw new Refusal('human', 403);
  const answer = await fetch(CHECK, {
    method: 'POST',
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token }).toString(),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  const result = answer === null ? undefined : parseObject(await answer.text());
  if (result === undefined) throw new Refusal('unavailable', 503);
  const passed =
    result['success'] === true &&
    result['hostname'] === new URL(env.ORIGIN).hostname &&
    result['action'] === 'create';
  if (!passed) throw new Refusal('human', 403);
}
