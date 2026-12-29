import { deviceOf } from '../accounts/device';
import { countAddition } from '../accounts/entries';
import { findReferenced, referenceTo } from '../accounts/references';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { LONGEST, takeFlow } from '../passkeys/flow';
import { verifyNewPasskey } from '../passkeys/verify';
import { useOnce } from '../security/single-use';
import { MOST, now } from '../settings';
import { changeToAccount } from './guards';

export const addPasskey = (visit: Visit): Promise<Response> =>
  changeToAccount(visit, 'fresh session', ({ account, hash }, body) => {
    const { env } = visit;
    const flow = takeFlow(visit);
    if (flow.purpose !== 'add' || flow.session !== hash) throw new Refusal('old');
    const passkey = {
      id: requiredText(body, 'id', LONGEST.id),
      algorithm: Number(body['algorithm']),
      publicKey: requiredText(body, 'publicKey', LONGEST.data),
      clientData: requiredText(body, 'clientData', LONGEST.data),
      authenticatorData: requiredText(body, 'authenticatorData', LONGEST.data),
    };
    const counter = verifyNewPasskey(env, passkey, flow.challenge);
    useOnce(env.db, `passkey:${flow.challenge}`);
    countAddition(env.db, account);
    const { id, algorithm, publicKey } = passkey;
    const added = env.db.run(
      `INSERT INTO passkeys (id, account_id, algorithm, public_key, counter, device, made)
       SELECT :id, :account, :algorithm, :publicKey, :counter, :device, :now
       WHERE (SELECT COUNT(*) FROM passkeys WHERE account_id = :account) < :most
       ON CONFLICT DO NOTHING`,
      {
        id,
        account,
        algorithm,
        publicKey,
        counter,
        device: deviceOf(visit.request),
        now: now(),
        most: MOST.passkeysPerAccount,
      },
    );
    if (added === 0) throw new Refusal('too-many');
    return visit.json({ ok: true });
  });

export const removePasskey = (visit: Visit): Promise<Response> =>
  changeToAccount(visit, 'fresh session', ({ account }, body) => {
    const { db } = visit.env;
    const { id } = findReferenced(
      db.all<{ id: string }>('SELECT id FROM passkeys WHERE account_id = :account', { account }),
      requiredText(body, 'ref'),
      (row) => referenceTo(account, 'passkey', row.id),
    );
    db.run('DELETE FROM passkeys WHERE id = :id', { id });
    return visit.json({ ok: true });
  });
