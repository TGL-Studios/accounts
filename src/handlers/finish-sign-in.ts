import type { ProviderName } from '../../shared/answers';
import { findSession, type Session } from '../accounts/sessions';
import { admit, findOwner, renewSession, showBan } from '../accounts/standing';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { readAnswer, type Answer } from '../providers/answer';
import { limitByNetwork } from '../security/limits';
import { useOnce } from '../security/single-use';
import { link, type Identity } from './link';

export async function finishSignIn(visit: Visit, provider: ProviderName): Promise<Response> {
  limitByNetwork(visit, 'back', 120);
  const answer = await readAnswer(visit, provider);
  if (answer === undefined) return visit.redirect('/');
  return visit.redirect(visit.env.db.transaction(() => settle(visit, provider, answer)));
}

/** Returns where the browser goes next. */
function settle(visit: Visit, provider: ProviderName, { flow, person }: Answer): string {
  const { env } = visit;
  const { owner, ban } = findOwner(env, provider, person.outerId);
  const identity = { provider, outerId: person.outerId, owner, ban };
  // Before anything is written, so that a banned player costs us nothing.
  if (ban !== undefined && flow.purpose === 'sign-in') return showBan(visit, ban);
  if (person.answer !== undefined) useOnce(env.db, person.answer);
  if (flow.purpose === 'sign-in') return signIn(visit, identity);

  const session = findSession(visit);
  // The person who comes back must be the one who asked.
  if (session?.hash !== flow.session) throw new Refusal('old');
  return flow.purpose === 'link' ? link(visit, session, identity) : confirm(visit, session, identity);
}

function signIn(visit: Visit, { provider, outerId, owner }: Identity): string {
  if (owner !== undefined) return admit(visit, owner);
  // Nothing is stored until the username is chosen.
  visit.seal('proof', { step: 'create', provider, outerId });
  return '/username';
}

function confirm(visit: Visit, session: Session, { owner }: Identity): string {
  if (owner?.id !== session.account) throw new Refusal('not-yours');
  renewSession(visit, session.account);
  return '/';
}
