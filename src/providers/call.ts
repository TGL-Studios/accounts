import { parseObject, type JsonObject } from '../http/json';
import { providerRefusal } from '../http/refusal';
import type { ProviderName } from '../../shared/answers';
import type { SignInAnswer } from './provider';

export async function askProvider(name: ProviderName, address: string, init: RequestInit): Promise<string> {
  let status: string | number;
  try {
    const answer = await fetch(address, { ...init, redirect: 'manual', signal: AbortSignal.timeout(8000) });
    if (answer.status === 200) return await answer.text();
    ({ status } = answer);
  } catch (error) {
    status = error instanceof Error ? error.name : 'unknown';
  }
  console.warn(JSON.stringify({ kind: 'provider', provider: name, status }));
  throw providerRefusal(name);
}

/** Without the content type set by hand, Workers say text/plain, and Steam answers with a redirect. */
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

export const swapCode = (
  name: ProviderName,
  address: string,
  client: { id: string; secret: string },
  { query, verifier, redirectUri }: SignInAnswer,
): Promise<JsonObject> =>
  askForObject(
    name,
    address,
    form({
      grant_type: 'authorization_code',
      code: query.get('code') ?? '',
      redirect_uri: redirectUri,
      code_verifier: verifier,
      client_id: client.id,
      client_secret: client.secret,
    }),
  );
