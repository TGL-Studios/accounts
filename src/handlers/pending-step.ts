import type { PendingStep, PendingView } from '../../shared/answers';
import { requireSession } from '../accounts/sessions';
import { gameName } from '../games/clients';
import { findGameVisit } from '../games/visits';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { limitByNetwork } from '../security/rate-limit';
import type { Sealed } from '../security/sealing';
import { FOREVER } from '../settings';

export async function pendingStep(visit: Visit): Promise<Response> {
  await limitByNetwork(visit, visit.env.LIMIT_60, 'pending');
  const proof = await visit.unseal('proof');
  if (proof === undefined) throw new Refusal('old');
  const game = await findGameVisit(visit);
  const view: PendingView = {
    game: game === undefined ? null : gameName(game.client),
    ...(await describe(visit, proof)),
  };
  return visit.json(view);
}

async function describe(visit: Visit, proof: Sealed['proof']): Promise<PendingStep> {
  switch (proof.step) {
    case 'create':
      return {
        step: 'create',
        provider: proof.provider,
        turnstile: visit.env.TURNSTILE === 'on' ? visit.env.TURNSTILE_KEY : null,
      };
    case 'banned':
      return { step: 'banned', until: proof.until >= FOREVER ? null : proof.until, reason: proof.reason };
    case 'keep': {
      const { username, delete_at: deleteAt } = await findAccount(visit.env.DB, proof.account);
      if (deleteAt === null) throw new Refusal('old');
      return { step: 'keep', username, deleteAt };
    }
    case 'merge': {
      const session = await requireSession(visit);
      if (session.hash !== proof.session) throw new Refusal('old');
      const other = await findAccount(visit.env.DB, proof.other);
      return { step: 'merge', provider: proof.provider, mine: session.username, other: other.username };
    }
  }
}

async function findAccount(
  db: D1Database,
  id: string,
): Promise<{ username: string; delete_at: number | null }> {
  const account = await db
    .prepare('SELECT username, delete_at FROM accounts WHERE id = ?')
    .bind(id)
    .first<{ username: string; delete_at: number | null }>();
  if (account === null) throw new Refusal('old');
  return account;
}
