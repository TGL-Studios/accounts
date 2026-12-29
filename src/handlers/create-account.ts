import { makeAccount } from '../accounts/new-account';
import { startSession } from '../accounts/sessions';
import { checkUsername } from '../accounts/usernames';
import { requiredText, type Visit } from '../http/visit';
import { limitByNetwork, limitBySite } from '../security/limits';
import { requireHuman } from '../security/turnstile';
import { DAY, MOST } from '../settings';
import { changeByVisitor, requireProof } from './guards';

export async function createAccount(visit: Visit): Promise<Response> {
  const { env } = visit;
  const body = await changeByVisitor(visit, 'create', 30);
  const proof = requireProof(visit, 'create');
  const username = requiredText(body, 'username');
  checkUsername(username);
  await requireHuman(env, body['human']);
  env.db.transaction(() => {
    startSession(visit, makeAccount(env, proof, username));
    // Last, so that a name that is taken doesn't count.
    limitBySite(visit, 'created', MOST.newAccountsPerSiteADay, DAY);
    limitByNetwork(visit, 'created', MOST.newAccountsPerNetworkADay, DAY);
  });
  visit.cookies.drop('proof');
  return visit.json({ to: '/second' });
}
