import { deviceOf } from '../accounts/device';
import { findReferenced, referenceTo } from '../accounts/references';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { LONGEST, takeFlow } from '../passkeys/flow';
import { verifyNewPasskey } from '../passkeys/verify';
import { useOnce } from '../security/single-use';
import { MOST, now } from '../settings';
import { changeToAccount } from './guards';

export async function addPasskey(visit: Visit): Promise<Response> {
  const { body, session } = await changeToAccount(visit, 'fresh session');
  const flow = await takeFlow(visit);
  if (flow.purpose !== 'add' || flow.session !== session.hash) throw new Refusal('old');
  const passkey = {
    id: requiredText(body, 'id', LONGEST.id),
    algorithm: Number(body['algorithm']),
    publicKey: requiredText(body, 'publicKey', LONGEST.data),
    clientData: requiredText(body, 'clientData', LONGEST.data),
    authenticatorData: requiredText(body, 'authenticatorData', LONGEST.data),
  };
  const counter = await verifyNewPasskey(visit.env, passkey, flow.challenge);
  await useOnce(visit.env, `passkey:${flow.challenge}`);
  const { meta } = await visit.env.DB.prepare(
    `INSERT INTO passkeys (id, account_id, algorithm, public_key, counter, device, made)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE (SELECT COUNT(*) FROM passkeys WHERE account_id = ?2) < ?8
     ON CONFLICT DO NOTHING`,
  )
    .bind(
      passkey.id,
      session.account,
      passkey.algorithm,
      passkey.publicKey,
      counter,
      deviceOf(visit.request),
      now(),
      MOST.passkeysPerAccount,
    )
    .run();
  if (meta.changes === 0) throw new Refusal('too-many');
  return visit.json({ ok: true });
}

export async function removePasskey(visit: Visit): Promise<Response> {
  const { body, session } = await changeToAccount(visit, 'fresh session');
  const { DB } = visit.env;
  const { id } = await findReferenced<{ id: string }>(
    DB.prepare('SELECT id FROM passkeys WHERE account_id = ?').bind(session.account),
    requiredText(body, 'ref'),
    (row) => referenceTo(session.account, 'passkey', row.id),
  );
  await DB.prepare('DELETE FROM passkeys WHERE id = ? AND account_id = ?').bind(id, session.account).run();
  return visit.json({ ok: true });
}
