import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { isSame, secretValues, sha256 } from '../security/hashing';
import { limitByNetwork } from '../security/limits';
import { findClient, type Client } from './clients';

function credentialsOf(request: Request): { id: string; secret: string } | undefined {
  const encoded = /^basic (\S+)$/iu.exec(request.headers.get('authorization') ?? '')?.[1];
  if (encoded === undefined) return undefined;
  const [id = '', ...secret] = Buffer.from(encoded, 'base64').toString().split(':');
  return { id, secret: secret.join(':') };
}

export function requireClient(visit: Visit): Client {
  const { id = '', secret = '' } = credentialsOf(visit.request) ?? {};
  const client = findClient(id);
  const hash = sha256(secret);
  const isKnown = secretValues(visit.env.clientHashes[client?.id ?? ''] ?? '').some((known) =>
    isSame(known, hash),
  );
  if (client !== undefined && isKnown) return client;
  limitByNetwork(visit, 'stranger', 60);
  throw new Refusal('invalid_client', 401);
}
