import { requireFreshSession, requireSession, type Session } from '../accounts/sessions';
import type { JsonObject } from '../http/json';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { limitBy, limitByNetwork } from '../security/rate-limit';
import type { Sealed } from '../security/sealing';

export async function changeByVisitor(
  visit: Visit,
  action: string,
  limit = visit.env.LIMIT_30,
): Promise<JsonObject> {
  const body = await visit.change();
  await limitByNetwork(visit, limit, action);
  return body;
}

export async function changeBySession(visit: Visit): Promise<{ body: JsonObject; session: Session }> {
  const body = await visit.change();
  const session = await requireSession(visit);
  await limitBy(visit.env.LIMIT_30, `session:${session.hash}`);
  return { body, session };
}

export async function changeToAccount(
  visit: Visit,
  needs: 'session' | 'fresh session',
): Promise<{ body: JsonObject; session: Session }> {
  const body = await visit.change();
  const session = await (needs === 'session' ? requireSession(visit) : requireFreshSession(visit));
  await limitBy(visit.env.LIMIT_10, `account:${session.account}`);
  return { body, session };
}

type Proof = Sealed['proof'];

export async function requireProof<S extends Proof['step']>(
  visit: Visit,
  step: S,
): Promise<Extract<Proof, { step: S }>> {
  const proof = await visit.unseal('proof');
  const isForStep = (some: Proof | undefined): some is Extract<Proof, { step: S }> => some?.step === step;
  if (!isForStep(proof)) throw new Refusal('old');
  return proof;
}
