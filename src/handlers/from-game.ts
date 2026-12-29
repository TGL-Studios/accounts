import { countEntry } from '../accounts/entries';
import { findClient, isReturnAddress } from '../games/clients';
import { issueCode } from '../games/codes';
import { answerAddress, findGameVisit } from '../games/visits';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { limitByNetwork } from '../security/limits';
import { changeBySession, changeByVisitor } from './guards';

const LONGEST_STATE = 512;

export function authorize(visit: Visit): Response {
  limitByNetwork(visit, 'authorize', 240);
  const client = findClient(visit.query('client_id'));
  const redirectUri = visit.query('redirect_uri');
  const state = visit.query('state');
  // Until the address is known to belong to the client, the browser must not be sent there.
  const isFromGame = client !== undefined && isReturnAddress(visit.env, client, redirectUri);
  if (!isFromGame || state === '' || state.length > LONGEST_STATE) throw new Refusal('game');

  const game = { client: client.id, redirectUri, state, challenge: visit.query('code_challenge') };
  const isCodeFlow = visit.query('response_type') === 'code';
  const hasChallenge = visit.query('code_challenge_method') === 'S256' && /^[\w-]{43}$/u.test(game.challenge);
  if (!isCodeFlow || !hasChallenge)
    return visit.redirect(answerAddress(visit.env, game, { error: 'invalid_request' }));

  visit.seal('game', game);
  return visit.redirect(visit.cookies.get('session') === undefined ? '/?game' : '/continue');
}

export function continueToGame(visit: Visit): Promise<Response> {
  return changeBySession(visit, ({ account }) => {
    const game = findGameVisit(visit);
    if (game === undefined) return visit.json({ to: '/' });
    countEntry(visit.env.db, account);
    return visit.json({ to: issueCode(visit, game, account) });
  });
}

export async function cancel(visit: Visit): Promise<Response> {
  await changeByVisitor(visit, 'cancel');
  const game = findGameVisit(visit);
  visit.cookies.drop('game');
  return visit.json({
    to: game === undefined ? '/' : answerAddress(visit.env, game, { error: 'access_denied' }),
  });
}
