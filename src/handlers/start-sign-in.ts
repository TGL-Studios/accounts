import { requireFreshSession, requireSession } from '../accounts/sessions';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { isProviderName, PROVIDERS, redirectUriOf } from '../providers/index';
import { random, sha256 } from '../security/hashing';
import { changeByVisitor } from './guards';

export async function startSignIn(visit: Visit): Promise<Response> {
  const body = await changeByVisitor(visit, 'start');
  const provider = requiredText(body, 'provider');
  const purpose = requiredText(body, 'purpose');
  if (!isProviderName(provider)) throw new Refusal('request');

  const flow = { provider, state: random(32), verifier: random(32), nonce: random(32) };
  if (purpose === 'sign-in') {
    await visit.seal('flow', { ...flow, purpose });
  } else if (purpose === 'link' || purpose === 'confirm') {
    const session = await (purpose === 'link' ? requireFreshSession(visit) : requireSession(visit));
    await visit.seal('flow', { ...flow, purpose, session: session.hash });
  } else {
    throw new Refusal('request');
  }

  const to = PROVIDERS[provider].signInAddress(visit.env, {
    state: flow.state,
    nonce: flow.nonce,
    challenge: await sha256(flow.verifier),
    redirectUri: redirectUriOf(visit.env, provider),
  });
  return visit.json({ to });
}
