import { requireFreshSession, requireSession } from '../accounts/sessions';
import type { JsonObject } from '../http/json';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { ALGORITHM_NUMBERS } from '../passkeys/algorithms';
import { relyingParty } from '../passkeys/verify';
import { random } from '../security/hashing';
import { LASTS, MOST } from '../settings';
import { changeByVisitor } from './guards';

export async function passkeyOptions(visit: Visit): Promise<Response> {
  const purpose = requiredText(await changeByVisitor(visit, 'passkey'), 'purpose');
  const provider = 'passkey';
  const challenge = random(32);
  if (purpose === 'add') return visit.json(creationOptions(visit, challenge));
  if (purpose === 'sign-in') {
    visit.seal('flow', { provider, challenge, purpose });
  } else if (purpose === 'confirm') {
    const { hash: session } = requireSession(visit);
    visit.seal('flow', { provider, challenge, purpose, session });
  } else {
    throw new Refusal('request');
  }
  return visit.json({
    challenge,
    timeout: LASTS.flow * 1000,
    rpId: relyingParty(visit.env),
    allowCredentials: [],
    userVerification: 'required',
  });
}

function creationOptions(visit: Visit, challenge: string): JsonObject {
  const { account, username, hash } = requireFreshSession(visit);
  const own = visit.env.db.all<{ id: string }>('SELECT id FROM passkeys WHERE account_id = :account', {
    account,
  });
  if (own.length >= MOST.passkeysPerAccount) throw new Refusal('too-many');
  visit.seal('flow', { provider: 'passkey', challenge, purpose: 'add', session: hash });
  return {
    challenge,
    timeout: LASTS.flow * 1000,
    rp: { id: relyingParty(visit.env), name: 'TGL Studios' },
    user: { id: Buffer.from(account).toString('base64url'), name: username, displayName: username },
    pubKeyCredParams: ALGORITHM_NUMBERS.map((alg) => ({ type: 'public-key', alg })),
    excludeCredentials: own.map(({ id }) => ({ type: 'public-key', id })),
    authenticatorSelection: {
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'required',
    },
    attestation: 'none',
  };
}
