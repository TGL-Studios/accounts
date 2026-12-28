import { requireSession, startSession } from '../accounts/sessions';
import { admit, type Standing } from '../accounts/standing';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { LONGEST, takeFlow } from '../passkeys/flow';
import { verifyPasskeyUse, type StoredPasskey } from '../passkeys/verify';
import { useOnce } from '../security/single-use';
import { changeByVisitor } from './guards';

export async function usePasskey(visit: Visit): Promise<Response> {
  const body = await changeByVisitor(visit, 'passkey');
  const flow = await takeFlow(visit);
  if (flow.purpose === 'add') throw new Refusal('old');
  const { DB } = visit.env;
  const id = requiredText(body, 'id', LONGEST.id);
  const passkey = await DB.prepare(
    `SELECT a.id, a.delete_at, a.ban_until, a.ban_reason, p.algorithm, p.public_key, p.counter
     FROM passkeys p JOIN accounts a ON a.id = p.account_id WHERE p.id = ?`,
  )
    .bind(id)
    .first<Standing & StoredPasskey>();
  if (passkey === null) throw new Refusal('passkey');

  const use = {
    clientData: requiredText(body, 'clientData', LONGEST.data),
    authenticatorData: requiredText(body, 'authenticatorData', LONGEST.data),
    signature: requiredText(body, 'signature', LONGEST.data),
  };
  const counter = await verifyPasskeyUse(visit.env, use, flow.challenge, passkey);
  await useOnce(visit.env, `passkey:${flow.challenge}`);
  if (counter !== passkey.counter) {
    await DB.prepare('UPDATE passkeys SET counter = ?1 WHERE id = ?2 AND counter < ?1')
      .bind(counter, id)
      .run();
  }
  if (flow.purpose === 'sign-in') return visit.json({ to: await admit(visit, passkey) });

  const session = await requireSession(visit);
  if (session.hash !== flow.session) throw new Refusal('old');
  if (passkey.id !== session.account) throw new Refusal('not-yours');
  await DB.batch(await startSession(visit, session.account));
  return visit.json({ to: '/' });
}
