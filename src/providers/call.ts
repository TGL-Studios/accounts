import { nameOf } from '../alerts/errors';
import { parseObject, type JsonObject } from '../http/json';
import { providerRefusal, Refusal } from '../http/refusal';
import type { ProviderName } from '../../shared/answers';
import type { SignInAnswer } from './provider';

type Reply = { status: number; text: string };

function fail(name: ProviderName, status: string | number): never {
  console.warn(JSON.stringify({ kind: 'provider', provider: name, status }));
  throw providerRefusal(name);
}

async function ask(name: ProviderName, address: string, init: RequestInit): Promise<Reply> {
  try {
    const answer = await fetch(address, { ...init, redirect: 'manual', signal: AbortSignal.timeout(8000) });
    return { status: answer.status, text: await answer.text() };
  } catch (error) {
    return fail(name, nameOf(error));
  }
}

async function askProvider(name: ProviderName, address: string, init: RequestInit): Promise<string> {
  const { status, text } = await ask(name, address, init);
  return status === 200 ? text : fail(name, status);
}

export async function askTwice(name: ProviderName, address: string, init: RequestInit): Promise<string> {
  try {
    return await askProvider(name, address, init);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return askProvider(name, address, init);
  }
}

export const form = (fields: Readonly<Record<string, string>>): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
});

export async function askForObject(
  name: ProviderName,
  address: string,
  init: RequestInit,
): Promise<JsonObject> {
  const object = parseObject(await askProvider(name, address, init));
  if (object === undefined) throw providerRefusal(name);
  return object;
}

export async function swapCode(
  name: ProviderName,
  address: string,
  client: { id: string; secret: string },
  { query, verifier, redirectUri }: SignInAnswer,
): Promise<JsonObject> {
  const question = form({
    grant_type: 'authorization_code',
    code: query.get('code') ?? '',
    redirect_uri: redirectUri,
    code_verifier: verifier,
    client_id: client.id,
    client_secret: client.secret,
  });
  const { status, text } = await ask(name, address, question);
  const tokens = parseObject(text);
  if (status === 400 && tokens?.['error'] === 'invalid_grant') throw new Refusal('old');
  if (status !== 200 || tokens === undefined) return fail(name, status);
  return tokens;
}
