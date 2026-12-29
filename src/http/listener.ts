import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { hasCode, logError } from '../alerts/errors';
import type { Reason } from '../../shared/answers';
import type { Door } from './door';
import { LONGEST_BODY } from './visit';

export type Answer = (request: Request, ip: string) => Response | Promise<Response>;

type Body = Buffer<ArrayBuffer>;
type Service = { origin: string; door: Door; answer: Answer; report: (trouble: string) => void };

const METHODS = new Set(['GET', 'HEAD', 'POST']);
const FOR_GAMES = new Set(['/account/token', '/account/changes']);
const VISITOR_LEFT = ['ECONNRESET', 'ERR_STREAM_PREMATURE_CLOSE'];

class Refused extends Error {
  constructor(
    readonly status: number,
    readonly reason: Reason,
  ) {
    super(reason);
  }
}

function refuse(outgoing: ServerResponse, { status, reason }: Refused): void {
  outgoing.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    // What is left of a body that is too long would be read as the next request.
    ...(status === 413 ? { connection: 'close' } : {}),
    ...(status === 429 || status === 503 ? { 'retry-after': '60' } : {}),
  });
  outgoing.end(JSON.stringify({ error: reason }));
}

async function readBody(incoming: IncomingMessage): Promise<Body> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of incoming as AsyncIterable<Buffer>) {
    size += part.byteLength;
    if (size > LONGEST_BODY) throw new Refused(413, 'request');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function receive(incoming: IncomingMessage, door: Door, ip: string): Promise<Body> {
  if (!door.beginUpload(ip)) throw new Refused(429, 'too-many');
  try {
    return await readBody(incoming);
  } finally {
    door.endUpload(ip);
  }
}

function headersOf(incoming: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers))
    if (typeof value === 'string') headers.set(name, value);
  return headers;
}

async function send(outgoing: ServerResponse, response: Response): Promise<void> {
  outgoing.statusCode = response.status;
  outgoing.setHeaders(response.headers);
  const isLarge = response.headers.has('content-length');
  if (response.body !== null && isLarge) {
    await pipeline(response.body, outgoing);
    return;
  }
  const content = Buffer.from(await response.arrayBuffer());
  if (response.status !== 304) outgoing.setHeader('content-length', content.byteLength);
  outgoing.end(content);
}

async function handle(
  incoming: IncomingMessage,
  outgoing: ServerResponse,
  { origin, door, answer }: Service,
): Promise<void> {
  const { method = '', url = '', headers } = incoming;
  // Cloudflare sets this header, and nobody else can reach us.
  const ip = headers['cf-connecting-ip'];
  // Anything else before the path would change which host the address belongs to.
  if (!METHODS.has(method) || !url.startsWith('/') || typeof ip !== 'string')
    throw new Refused(400, 'request');

  const address = new URL(origin + url);
  const isForGames = FOR_GAMES.has(address.pathname);
  if (!isForGames && door.isTooMuch(ip)) throw new Refused(429, 'too-many');
  const body = method === 'POST' ? await receive(incoming, door, ip) : null;
  const request = new Request(address, { method, headers: headersOf(incoming), body });

  if (isForGames) {
    await send(outgoing, await answer(request, ip));
    return;
  }
  if (!door.enter()) throw new Refused(503, 'unavailable');
  try {
    await send(outgoing, await answer(request, ip));
  } finally {
    door.leave();
  }
}

export function createListener(service: Service): RequestListener {
  return (incoming, outgoing) => {
    handle(incoming, outgoing, service).catch((error: unknown) => {
      if (error instanceof Refused) {
        refuse(outgoing, error);
        return;
      }
      outgoing.destroy();
      if (hasCode(error, VISITOR_LEFT)) return;
      logError({ kind: 'error', address: 'listener' }, error);
      service.report('unavailable');
    });
  };
}
