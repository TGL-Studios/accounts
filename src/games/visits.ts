import type { Visit } from '../http/visit';
import { random, sha256 } from '../security/hashing';
import type { Sealed } from '../security/sealing';
import { LASTS, now } from '../settings';
import { findClient, isReturnAddress } from './clients';

export type GameVisit = Sealed['game'];

export async function findGameVisit(visit: Visit): Promise<GameVisit | undefined> {
  const game = await visit.unseal('game');
  const client = findClient(game?.client ?? '');
  if (game === undefined || client === undefined) return undefined;
  return isReturnAddress(visit.env, client, game.redirectUri) ? game : undefined;
}

export function answerAddress(
  env: Env,
  game: GameVisit,
  answer: { code: string } | { error: string },
): string {
  const query = new URLSearchParams({ ...answer, state: game.state, iss: env.ORIGIN });
  return `${game.redirectUri}?${query.toString()}`;
}

/** The caller runs the statement together with its own. */
export async function issueCode(
  { env, cookies }: Visit,
  game: GameVisit,
  account: string,
): Promise<{ address: string; statement: D1PreparedStatement }> {
  const code = random(32);
  cookies.drop('game');
  const statement = env.DB.prepare(
    'INSERT INTO codes (hash, client_id, account_id, redirect_uri, challenge, expires) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(await sha256(code), game.client, account, game.redirectUri, game.challenge, now() + LASTS.code);
  return { address: answerAddress(env, game, { code }), statement };
}
