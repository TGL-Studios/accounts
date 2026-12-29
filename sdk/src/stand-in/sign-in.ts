import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { askForName, problem } from './page.ts';
import { addAccount, findAccount, isBanned, now, type StandInClient, type World } from './state.ts';

const CODE_LASTS = 60;

export const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest();

function showPage(response: ServerResponse, status: number, html: string): void {
  response
    .writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    .end(html);
}

function newCode(world: World, client: StandInClient, query: URLSearchParams): string {
  const username = world.username ?? query.get('username') ?? '';
  const account = findAccount(world.state, username) ?? addAccount(world.state, username);
  const random = randomBytes(32).toString('base64url');
  const seals = client.secrets.map((secret) =>
    createHmac('sha256', sha256(secret))
      .update(`code:${random}:${query.get('state') ?? ''}`)
      .digest('base64url'),
  );
  const code = [random, ...seals].join('.');
  world.codes.set(code, {
    client: client.id,
    account: account.id,
    redirectUri: client.returnAddress,
    challenge: query.get('code_challenge') ?? '',
    expires: now() + CODE_LASTS,
  });
  return code;
}

/** Signs in whoever is set, or asks for a name, and sends the browser back to the game. */
export function signIn(world: World, query: URLSearchParams, response: ServerResponse): void {
  const client = world.clients.find(({ id }) => id === query.get('client_id'));
  const state = query.get('state') ?? '';
  // Until the address is known to belong to the client, the browser must not be sent there.
  const isFromGame = client !== undefined && query.get('redirect_uri') === client.returnAddress;
  if (!isFromGame || state === '' || state.length > 512) {
    showPage(response, 400, problem("This link from the game doesn't work."));
    return;
  }
  const goBack = (answer: { code: string } | { error: string }): void => {
    const back = new URLSearchParams({ ...answer, state, iss: world.origin });
    response.writeHead(302, { Location: `${client.returnAddress}?${back.toString()}` }).end();
  };

  const isCodeFlow = query.get('response_type') === 'code' && query.get('code_challenge_method') === 'S256';
  if (!isCodeFlow || !/^[\w-]{43}$/u.test(query.get('code_challenge') ?? '')) {
    goBack({ error: 'invalid_request' });
    return;
  }
  if (query.has('cancel')) {
    goBack({ error: 'access_denied' });
    return;
  }
  const username = world.username ?? query.get('username') ?? '';
  if (!/^\w{3,20}$/u.test(username)) {
    showPage(response, 200, askForName(query));
    return;
  }
  const account = findAccount(world.state, username);
  if (account !== undefined && isBanned(account)) {
    showPage(response, 403, problem("You're banned."));
    return;
  }
  goBack({ code: newCode(world, client, query) });
}
