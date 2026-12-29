import { timingSafeEqual } from 'node:crypto';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { digest } from '../security/hashing';
import { limitByNetwork } from '../security/limits';
import { CLIENTS, isClientId, type Client } from './clients';

function credentialsOf(request: Request): { id: string; secret: string } | undefined {
  const encoded = /^basic (\S+)$/iu.exec(request.headers.get('authorization') ?? '')?.[1];
  if (encoded === undefined) return undefined;
  const [, id, secret] = /^([^:]+):(.+)$/su.exec(Buffer.from(encoded, 'base64').toString()) ?? [];
  return id === undefined || secret === undefined ? undefined : { id, secret };
}

function findClient({ env, request }: Visit): Client | undefined {
  const sent = credentialsOf(request);
  if (sent === undefined || !isClientId(sent.id)) return undefined;
  const hash = digest(sent.secret);
  const isKnown = env.clientHashes[sent.id].some((known) => timingSafeEqual(known, hash));
  return isKnown ? CLIENTS[sent.id] : undefined;
}

export function requireClient(visit: Visit): Client {
  const client = findClient(visit);
  if (client !== undefined) return client;
  limitByNetwork(visit, 'stranger', 60);
  throw new Refusal('invalid_client', 401);
}
