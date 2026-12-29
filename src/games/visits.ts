import type { Env } from '../env';
import type { Visit } from '../http/visit';
import type { Sealed } from '../security/sealing';
import { CLIENTS, isReturnAddress } from './clients';

export type GameVisit = Sealed['game'];

export function findGameVisit(visit: Visit): GameVisit | undefined {
  const game = visit.unseal('game');
  if (game === undefined) return undefined;
  return isReturnAddress(visit.env, CLIENTS[game.client], game.redirectUri) ? game : undefined;
}

export function answerAddress(
  { origin }: Env,
  game: GameVisit,
  answer: { code: string } | { error: string },
): string {
  const query = new URLSearchParams({ ...answer, state: game.state, iss: origin });
  return `${game.redirectUri}?${query.toString()}`;
}
