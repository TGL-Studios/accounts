import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { isSame, secretValues, sha256 } from '../security/hashing';
import { findClient, type Client } from './clients';

function credentialsOf(request: Request): { id: string; secret: string } | undefined {
  const encoded = /^basic (\S+)$/iu.exec(request.headers.get('authorization') ?? '')?.[1];
  if (encoded === undefined) return undefined;
  try {
    const [id = '', ...secret] = atob(encoded).split(':');
    return { id, secret: secret.join(':') };
  } catch {
    return undefined;
  }
}

export async function requireClient({ request, env }: Visit): Promise<Client> {
  const credentials = credentialsOf(request);
  const client = findClient(credentials?.id ?? '');
  const hash = await sha256(credentials?.secret ?? '');
  const isKnown = secretValues(client?.secretHashes(env) ?? '').some((known) => isSame(known, hash));
  if (client === undefined || !isKnown) throw new Refusal('invalid_client', 401);
  return client;
}
