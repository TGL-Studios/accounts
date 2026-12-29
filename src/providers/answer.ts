import type { ProviderName } from '../../shared/answers';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { isSame } from '../security/hashing';
import type { Sealed } from '../security/sealing';
import { PROVIDERS, redirectUriOf } from './index';
import type { Person } from './provider';

type Flow = Extract<Sealed['flow'], { provider: ProviderName }>;

export type Answer = { flow: Flow; person: Person };

/** Who came back from the provider, and what they set out to do. Undefined if they changed their mind there. */
export async function readAnswer(visit: Visit, provider: ProviderName): Promise<Answer | undefined> {
  const flow = visit.unseal('flow');
  visit.cookies.drop('flow');
  const issuer = visit.query('iss');
  const isAnswer =
    flow?.provider === provider &&
    isSame(visit.query('state'), flow.state) &&
    (issuer === '' || issuer === PROVIDERS[provider].issuer);
  if (!isAnswer) throw new Refusal('old');
  if (visit.query('error') !== '' || visit.query('openid.mode') === 'cancel') return undefined;

  const person = await PROVIDERS[provider].identify(visit.env, {
    query: visit.url.searchParams,
    state: flow.state,
    verifier: flow.verifier,
    nonce: flow.nonce,
    redirectUri: redirectUriOf(visit.env, provider),
  });
  return { flow, person };
}
