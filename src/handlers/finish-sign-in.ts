import { findBar } from '../accounts/bans';
import { findSession, startSession, type Session } from '../accounts/sessions';
import { admit, banOf, findByLogin, showBan } from '../accounts/standing';
import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { PROVIDERS, redirectUriOf } from '../providers/index';
import type { ProviderName } from '../../shared/answers';
import { isSame } from '../security/hashing';
import { limitByNetwork } from '../security/rate-limit';
import { MOST, now } from '../settings';

type Identity = { provider: ProviderName; outerId: string };

export async function finishSignIn(visit: Visit, provider: ProviderName): Promise<Response> {
  await limitByNetwork(visit, visit.env.LIMIT_30, 'back');
  const flow = await visit.unseal('flow');
  visit.cookies.drop('flow');
  const issuer = visit.query('iss');
  const isAnswer =
    flow?.provider === provider &&
    isSame(visit.query('state'), flow.state) &&
    (issuer === '' || issuer === PROVIDERS[provider].issuer);
  if (!isAnswer) throw new Refusal('old');
  const wasCancelled = visit.query('error') !== '' || visit.query('openid.mode') === 'cancel';
  if (wasCancelled) return visit.redirect('/');

  const outerId = await PROVIDERS[provider].identify(visit.env, {
    query: visit.url.searchParams,
    state: flow.state,
    verifier: flow.verifier,
    nonce: flow.nonce,
    redirectUri: redirectUriOf(visit.env, provider),
  });
  const identity = { provider, outerId };
  if (flow.purpose === 'sign-in') return visit.redirect(await signIn(visit, identity));

  const session = await findSession(visit);
  // The person who comes back must be the one who asked.
  if (session?.hash !== flow.session) throw new Refusal('old');
  return visit.redirect(await (flow.purpose === 'link' ? link : confirm)(visit, session, identity));
}

async function signIn(visit: Visit, { provider, outerId }: Identity): Promise<string> {
  const account = await findByLogin(visit.env.DB, provider, outerId);
  if (account !== undefined) return admit(visit, account);
  const bar = await findBar(visit.env, provider, outerId);
  if (bar !== undefined) return showBan(visit, bar);
  // Nothing is stored until the username is chosen.
  await visit.seal('proof', { step: 'create', provider, outerId });
  return '/username';
}

async function confirm(visit: Visit, session: Session, { provider, outerId }: Identity): Promise<string> {
  const account = await findByLogin(visit.env.DB, provider, outerId);
  if (account?.id !== session.account) throw new Refusal('not-yours');
  await visit.env.DB.batch(await startSession(visit, session.account));
  return '/';
}

async function link(visit: Visit, session: Session, { provider, outerId }: Identity): Promise<string> {
  const owner = await findByLogin(visit.env.DB, provider, outerId);
  if (owner?.id === session.account) return '/';
  if (owner !== undefined) {
    if (banOf(owner) !== undefined || owner.delete_at !== null) throw new Refusal('taken');
    await visit.seal('proof', { step: 'merge', provider, outerId, other: owner.id, session: session.hash });
    return '/merge';
  }
  if ((await findBar(visit.env, provider, outerId)) !== undefined) throw new Refusal('taken');
  const { meta } = await visit.env.DB.prepare(
    `INSERT INTO logins (provider, outer_id, account_id, made)
     SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM logins WHERE account_id = ?3) < ?5
     ON CONFLICT DO NOTHING`,
  )
    .bind(provider, outerId, session.account, now(), MOST.loginsPerAccount)
    .run();
  if (meta.changes === 0) throw new Refusal('too-many');
  return '/';
}
