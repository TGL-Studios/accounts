import { findGameVisit } from './games/visits';
import { accountPage } from './handlers/account-page';
import { backup } from './handlers/backup';
import { createAccount } from './handlers/create-account';
import { finishSignIn } from './handlers/finish-sign-in';
import { authorize, cancel, continueToGame } from './handlers/from-game';
import { changes, token } from './handlers/game-server';
import { health } from './handlers/health';
import { deleteAccount, keepAccount, signOut, signOutDevice, signOutEverywhere } from './handlers/leave';
import { merge } from './handlers/merge';
import { addPasskey, removePasskey } from './handlers/own-passkeys';
import { passkeyOptions } from './handlers/passkey-options';
import { pendingStep } from './handlers/pending-step';
import { rename } from './handlers/rename';
import { startSignIn } from './handlers/start-sign-in';
import { unlink } from './handlers/unlink';
import { usePasskey } from './handlers/use-passkey';
import { Refusal } from './http/refusal';
import type { Visit } from './http/visit';
import type { Reason } from '../shared/answers';

type Handler = (visit: Visit) => Response | Promise<Response>;

/** Addresses the browser itself opens, so a refusal has to become a page. */
const OPENED: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  ['GET /account/authorize', authorize],
  ['GET /account/back/google', (visit): Promise<Response> => finishSignIn(visit, 'google')],
  ['GET /account/back/discord', (visit): Promise<Response> => finishSignIn(visit, 'discord')],
  ['GET /account/back/steam', (visit): Promise<Response> => finishSignIn(visit, 'steam')],
]);

const ASKED: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  ['GET /account/me', accountPage],
  ['GET /account/pending', pendingStep],
  ['GET /account/health', health],
  ['GET /account/backup', backup],

  ['POST /account/start', startSignIn],
  ['POST /account/create', createAccount],
  ['POST /account/continue', continueToGame],
  ['POST /account/cancel', cancel],
  ['POST /account/keep', keepAccount],

  ['POST /account/username', rename],
  ['POST /account/unlink', unlink],
  ['POST /account/merge', merge],
  ['POST /account/delete', deleteAccount],
  ['POST /account/signout', signOut],
  ['POST /account/signout-everywhere', signOutEverywhere],
  ['POST /account/sessions/end', signOutDevice],

  ['POST /account/passkey/options', passkeyOptions],
  ['POST /account/passkey/add', addPasskey],
  ['POST /account/passkey/use', usePasskey],
  ['POST /account/passkey/remove', removePasskey],

  ['POST /account/token', token],
  ['GET /account/changes', changes],
]);

/** Refusals that are our problem, or a provider's, and not the player's. */
const TROUBLES: ReadonlySet<Reason> = new Set(['full', 'provider', 'unavailable']);

export async function route(visit: Visit, report: (trouble: string) => void): Promise<Response> {
  const address = `${visit.request.method} ${visit.url.pathname}`;
  const opened = OPENED.get(address);
  const handler = opened ?? ASKED.get(address) ?? notFound;
  try {
    return await handler(visit);
  } catch (error) {
    visit.cookies.undo();
    const refusal = error instanceof Refusal ? error : unexpected(address, error);
    if (TROUBLES.has(refusal.reason))
      report([refusal.reason, refusal.details['provider']].filter(Boolean).join(' '));
    return opened === undefined ? asJson(visit, refusal) : asPage(visit, refusal);
  }
}

const notFound: Handler = () => {
  throw new Refusal('address', 404);
};

const codeOf = (error: unknown): unknown =>
  error instanceof Error && 'errcode' in error ? error.errcode : undefined;

function unexpected(address: string, error: unknown): Refusal {
  // Only the kind of error, because its text could hold something about a player.
  const name = error instanceof Error ? error.name : 'unknown';
  console.error(JSON.stringify({ kind: 'error', address, name, code: codeOf(error) }));
  return new Refusal('unavailable', 503);
}

function asPage(visit: Visit, { reason, details }: Refusal): Response {
  const query = new URLSearchParams({ why: reason });
  for (const [name, value] of Object.entries(details)) query.set(name, String(value));
  if (findGameVisit(visit) !== undefined) query.set('game', '1');
  return visit.redirect(`/problem?${query.toString()}`);
}

function asJson(visit: Visit, { reason, status, details }: Refusal): Response {
  const headers: Record<string, string> = {};
  if (reason === 'invalid_client') headers['www-authenticate'] = 'Basic realm="TGL"';
  if (status === 429 || status === 503) headers['retry-after'] = reason === 'too-often' ? '3600' : '60';
  return visit.json({ error: reason, ...details }, status, headers);
}
