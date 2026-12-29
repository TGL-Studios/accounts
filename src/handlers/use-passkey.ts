import { findSession } from '../accounts/sessions';
import { admit, banOf, renewSession, showBan, STANDING, type Standing } from '../accounts/standing';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { LONGEST, takeFlow } from '../passkeys/flow';
import { verifyPasskeyUse, type StoredPasskey } from '../passkeys/verify';
import { useOnce } from '../security/single-use';
import { changeByVisitor } from './guards';

export async function usePasskey(visit: Visit): Promise<Response> {
  const body = await changeByVisitor(visit, 'passkey');
  const id = requiredText(body, 'id', LONGEST.id);
  const use = {
    clientData: requiredText(body, 'clientData', LONGEST.data),
    authenticatorData: requiredText(body, 'authenticatorData', LONGEST.data),
    signature: requiredText(body, 'signature', LONGEST.data),
  };
  return visit.env.db.transaction(() => visit.json({ to: settle(visit, id, use) }));
}

type Use = Parameters<typeof verifyPasskeyUse>[1];

/** Returns where the browser goes next. */
function settle(visit: Visit, id: string, use: Use): string {
  const { env } = visit;
  const { db } = env;
  const flow = takeFlow(visit);
  if (flow.purpose === 'add') throw new Refusal('old');
  const passkey = db.get<Standing & StoredPasskey>(
    `SELECT ${STANDING}, p.algorithm, p.public_key AS publicKey, p.counter
     FROM passkeys p JOIN accounts a ON a.id = p.account_id WHERE p.id = :id`,
    { id },
  );
  if (passkey === undefined) throw new Refusal('passkey');
  const counter = verifyPasskeyUse(env, use, flow.challenge, passkey);
  const ban = banOf(passkey);
  // Before anything is written, like in finish-sign-in.ts.
  if (ban !== undefined) return showBan(visit, ban);
  useOnce(db, `passkey:${flow.challenge}`);
  if (counter !== passkey.counter)
    db.run('UPDATE passkeys SET counter = :counter WHERE id = :id', { counter, id });
  if (flow.purpose === 'sign-in') return admit(visit, passkey);

  const session = findSession(visit);
  if (session?.hash !== flow.session) throw new Refusal('old');
  if (passkey.id !== session.account) throw new Refusal('not-yours');
  renewSession(visit, session.account);
  return '/';
}
