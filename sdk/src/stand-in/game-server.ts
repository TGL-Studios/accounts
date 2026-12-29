import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';
import type { Position, Welcome } from '../contract.ts';
import { sha256 } from './sign-in.ts';
import { type Account, isBanned, now, readNews, type StandInClient, type World } from './state.ts';

const VERIFIER = /^[\w.~-]{43,128}$/u;

function json(response: ServerResponse, status: number, answer: object): void {
  response
    .writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    .end(JSON.stringify(answer));
}

function clientOf(world: World, request: IncomingMessage): StandInClient | undefined {
  const encoded = /^basic (\S+)$/iu.exec(request.headers.authorization ?? '')?.[1] ?? '';
  const [id = '', ...rest] = Buffer.from(encoded, 'base64').toString().split(':');
  const given = sha256(rest.join(':'));
  const client = world.clients.find((known) => known.id === id);
  return client?.secrets.some((secret) => timingSafeEqual(sha256(secret), given)) === true
    ? client
    : undefined;
}

function positionFrom(query: URLSearchParams): Position | undefined {
  const after = Number(query.get('after') ?? '');
  return Number.isSafeInteger(after) && after >= 0 ? { feed: query.get('feed') ?? '', after } : undefined;
}

/** A wrong try uses the code up as well. */
function takeCode(world: World, client: StandInClient, form: URLSearchParams): Account | undefined {
  const code = form.get('code') ?? '';
  const taken = world.codes.get(code);
  world.codes.delete(code);
  const challenge = sha256(form.get('code_verifier') ?? '').toString('base64url');
  const isGood =
    taken !== undefined &&
    taken.expires > now() &&
    taken.client === client.id &&
    taken.redirectUri === form.get('redirect_uri') &&
    taken.challenge === challenge;
  const account = isGood ? world.state.accounts.find(({ id }) => id === taken.account) : undefined;
  return account === undefined || isBanned(account) ? undefined : account;
}

function token(world: World, client: StandInClient, form: URLSearchParams, response: ServerResponse): void {
  if (form.get('grant_type') !== 'authorization_code') {
    json(response, 400, { error: 'unsupported_grant_type' });
    return;
  }
  const position = positionFrom(form);
  const isComplete = form.get('code') !== null && VERIFIER.test(form.get('code_verifier') ?? '');
  if (!isComplete || position === undefined) {
    json(response, 400, { error: 'invalid_request' });
    return;
  }
  const news = form.has('after') ? { news: readNews(world.state, client.id, position) } : {};
  const account = takeCode(world, client, form);
  if (account === undefined) {
    json(response, 400, { error: 'invalid_grant' });
    return;
  }
  if (!account.games.includes(client.id)) account.games.push(client.id);
  const welcome: Omit<Welcome, 'news'> = {
    account: { id: account.id, username: account.username },
    at: now(),
    ...(client.seesLogins === true ? { logins: account.logins } : {}),
  };
  json(response, 200, { ...welcome, ...news });
}

/** Answers what only a game's server may ask. */
export async function answerGame(
  world: World,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const { pathname, searchParams } = new URL(request.url ?? '/', world.origin);
  const asked = `${request.method ?? ''} ${pathname}`;
  if (asked !== 'POST /account/token' && asked !== 'GET /account/changes') {
    json(response, 404, { error: 'nothing' });
    return;
  }
  const client = clientOf(world, request);
  if (client === undefined) {
    json(response, 401, { error: 'invalid_client' });
  } else if (asked === 'POST /account/token') {
    token(world, client, new URLSearchParams(await text(request)), response);
  } else {
    const position = positionFrom(searchParams);
    if (position === undefined) json(response, 400, { error: 'invalid_request' });
    else json(response, 200, readNews(world.state, client.id, position));
  }
}
