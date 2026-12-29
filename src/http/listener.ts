import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import type { Door } from './door';
import { LONGEST_BODY } from './visit';

type Answer = (request: Request) => Response | Promise<Response>;

const METHODS = new Set(['GET', 'HEAD', 'POST']);
const FOR_GAMES = new Set(['/account/token', '/account/changes']);

function refuse(outgoing: ServerResponse, status: number, error: string): void {
  outgoing.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    // What is left of a body that is too long must not be read as the next request.
    ...(status === 413 ? { connection: 'close' } : {}),
    ...(status === 429 || status === 503 ? { 'retry-after': '60' } : {}),
  });
  outgoing.end(JSON.stringify({ error }));
}

/** Undefined if it is too long. */
async function readBody(incoming: IncomingMessage): Promise<Buffer<ArrayBuffer> | undefined> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of incoming as AsyncIterable<Buffer>) {
    size += part.byteLength;
    if (size > LONGEST_BODY) return undefined;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

function toRequest(incoming: IncomingMessage, address: string, body: Buffer<ArrayBuffer> | null): Request {
  const { method = 'GET' } = incoming;
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers))
    if (typeof value === 'string') headers.set(name, value);
  return new Request(address, { method, headers, body });
}

async function send(outgoing: ServerResponse, response: Response): Promise<void> {
  outgoing.statusCode = response.status;
  outgoing.setHeaders(response.headers);
  // Whatever names its length is large, and must not be in memory as a whole.
  if (response.body !== null && response.headers.has('content-length')) {
    await pipeline(response.body, outgoing);
    return;
  }
  const content = Buffer.from(await response.arrayBuffer());
  if (response.status !== 304) outgoing.setHeader('content-length', content.byteLength);
  outgoing.end(content);
}

type Service = { origin: string; door: Door; answer: Answer };

/** The games' servers prove who they are, and players must get into their games while the rest is under attack. */
async function handle(
  incoming: IncomingMessage,
  outgoing: ServerResponse,
  { origin, door, answer }: Service,
): Promise<void> {
  const { method = '', url = '' } = incoming;
  // Anything else before the path would change which host the address belongs to.
  if (!METHODS.has(method) || !url.startsWith('/')) {
    refuse(outgoing, 400, 'request');
    return;
  }
  // Cloudflare sets this header, and nobody else can reach us.
  const ip = String(incoming.headers['cf-connecting-ip']);
  const isForGames = FOR_GAMES.has(url.split('?')[0] ?? '');
  if (!isForGames && door.isTooMuch(ip)) {
    refuse(outgoing, 429, 'too-many');
    return;
  }

  let body: Buffer<ArrayBuffer> | null = null;
  if (method === 'POST') {
    if (!door.beginUpload(ip)) {
      refuse(outgoing, 429, 'too-many');
      return;
    }
    const read = await readBody(incoming).finally(() => {
      door.endUpload(ip);
    });
    if (read === undefined) {
      refuse(outgoing, 413, 'request');
      return;
    }
    body = read;
  }

  if (!isForGames && !door.enter()) {
    refuse(outgoing, 503, 'unavailable');
    return;
  }
  try {
    await send(outgoing, await answer(toRequest(incoming, origin + url, body)));
  } finally {
    if (!isForGames) door.leave();
  }
}

/** Turns Node's requests into the ones browsers and our handlers know. */
export function createListener(origin: string, door: Door, answer: Answer): RequestListener {
  return (incoming, outgoing) => {
    handle(incoming, outgoing, { origin, door, answer }).catch(() => {
      // The visitor went away in the middle of it, or sent something that isn't HTTP.
      outgoing.destroy();
    });
  };
}
