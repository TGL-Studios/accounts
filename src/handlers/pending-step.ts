import type { PendingStep, PendingView } from '../../shared/answers';
import { requireSession } from '../accounts/sessions';
import type { Database } from '../database';
import { CLIENTS } from '../games/clients';
import { findGameVisit } from '../games/visits';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { limitByNetwork } from '../security/limits';
import type { Sealed } from '../security/sealing';
import { FOREVER } from '../settings';

export function pendingStep(visit: Visit): Response {
  limitByNetwork(visit, 'pending', 240);
  const proof = visit.unseal('proof');
  if (proof === undefined) throw new Refusal('old');
  const game = findGameVisit(visit);
  const view: PendingView = {
    game: game === undefined ? null : CLIENTS[game.client].name,
    ...describe(visit, proof),
  };
  return visit.json(view);
}

function describe(visit: Visit, proof: Sealed['proof']): PendingStep {
  switch (proof.step) {
    case 'create':
      return {
        step: 'create',
        provider: proof.provider,
        turnstile: visit.env.turnstile?.key ?? null,
      };
    case 'banned':
      return { step: 'banned', until: proof.until >= FOREVER ? null : proof.until, reason: proof.reason };
    case 'keep': {
      const { username, deleteAt } = findAccount(visit.env.db, proof.account);
      if (deleteAt === null) throw new Refusal('old');
      return { step: 'keep', username, deleteAt };
    }
    case 'merge': {
      const session = requireSession(visit);
      if (session.hash !== proof.session) throw new Refusal('old');
      const other = findAccount(visit.env.db, proof.other);
      return { step: 'merge', provider: proof.provider, mine: session.username, other: other.username };
    }
  }
}

function findAccount(db: Database, id: string): { username: string; deleteAt: number | null } {
  const account = db.get<{ username: string; deleteAt: number | null }>(
    'SELECT username, delete_at AS deleteAt FROM accounts WHERE id = :id',
    { id },
  );
  if (account === undefined) throw new Refusal('old');
  return account;
}
