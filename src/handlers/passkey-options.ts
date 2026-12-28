import { requireFreshSession, requireSession } from '../accounts/sessions';
import type { JsonObject } from '../http/json';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { ALGORITHM_NUMBERS } from '../passkeys/algorithms';
import { relyingParty } from '../passkeys/verify';
import { bytesOf, toBase64url } from '../security/encoding';
import { random } from '../security/hashing';
import { LASTS, MOST } from '../settings';
import { changeByVisitor } from './guards';

export async function passkeyOptions(visit: Visit): Promise<Response> {
  const purpose = requiredText(await changeByVisitor(visit, 'passkey'), 'purpose');
  const provider = 'passkey';
  const challenge = random(32);
  if (purpose === 'add') return visit.json(await creationOptions(visit, challenge));
  if (purpose === 'sign-in') {
    await visit.seal('flow', { provider, challenge, purpose });
  } else if (purpose === 'confirm') {
    const { hash: session } = await requireSession(visit);
    await visit.seal('flow', { provider, challenge, purpose, session });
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

async function creationOptions(visit: Visit, challenge: string): Promise<JsonObject> {
  const { account, username, hash } = await requireFreshSession(visit);
  const { results } = await visit.env.DB.prepare('SELECT id FROM passkeys WHERE account_id = ?')
    .bind(account)
    .all<{ id: string }>();
  if (results.length >= MOST.passkeysPerAccount) throw new Refusal('too-many');
  await visit.seal('flow', { provider: 'passkey', challenge, purpose: 'add', session: hash });
  return {
    challenge,
    timeout: LASTS.flow * 1000,
    rp: { id: relyingParty(visit.env), name: 'TGL Studios' },
    user: { id: toBase64url(bytesOf(account)), name: username, displayName: username },
    pubKeyCredParams: ALGORITHM_NUMBERS.map((alg) => ({ type: 'public-key', alg })),
    excludeCredentials: results.map(({ id }) => ({ type: 'public-key', id })),
    authenticatorSelection: {
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'required',
    },
    attestation: 'none',
  };
}
