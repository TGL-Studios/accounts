import { requireFreshSession, requireSession, type Session } from '../accounts/sessions';
import type { JsonObject } from '../http/json';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { limitBy, limitByNetwork } from '../security/limits';
import type { Sealed } from '../security/sealing';

export async function changeByVisitor(visit: Visit, action: string, most = 120): Promise<JsonObject> {
  const body = await visit.change();
  limitByNetwork(visit, action, most);
  return body;
}

type Change<Result> = (session: Session, body: JsonObject) => Result;

/** Runs the change in a transaction, so what the session says stays true until it is done. */
export async function changeBySession<Result>(visit: Visit, change: Change<Result>): Promise<Result> {
  const body = await visit.change();
  return visit.env.db.transaction(() => {
    const session = requireSession(visit);
    limitBy(visit.env, `session:${session.hash}`, 30);
    return change(session, body);
  });
}

export async function changeToAccount<Result>(
  visit: Visit,
  needs: 'session' | 'fresh session',
  change: Change<Result>,
): Promise<Result> {
  const body = await visit.change();
  return visit.env.db.transaction(() => {
    const session = needs === 'session' ? requireSession(visit) : requireFreshSession(visit);
    limitBy(visit.env, `account:${session.account}`, 10);
    return change(session, body);
  });
}

type Proof = Sealed['proof'];

export function requireProof<S extends Proof['step']>(visit: Visit, step: S): Extract<Proof, { step: S }> {
  const proof = visit.unseal('proof');
  const isForStep = (some: Proof | undefined): some is Extract<Proof, { step: S }> => some?.step === step;
  if (!isForStep(proof)) throw new Refusal('old');
  return proof;
}
