import { SESSION_REFERENCE } from '../accounts/references';
import { endAllSessions, endSession } from '../accounts/sessions';
import { enter } from '../accounts/standing';
import { IS_ACTIVE, IS_NOT_BANNED } from '../database';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { LASTS, now } from '../settings';
import { changeBySession, changeByVisitor, changeToAccount, requireProof } from './guards';

export async function signOut(visit: Visit): Promise<Response> {
  await changeByVisitor(visit, 'sign-out');
  const token = visit.cookies.get('session');
  if (token !== undefined) await (await endSession(visit.env.DB, token)).run();
  return goodbye(visit);
}

export async function signOutEverywhere(visit: Visit): Promise<Response> {
  const { session } = await changeBySession(visit);
  await visit.env.DB.batch(endAllSessions(visit.env.DB, session.account));
  return goodbye(visit);
}

export async function signOutDevice(visit: Visit): Promise<Response> {
  const { body, session } = await changeBySession(visit);
  await visit.env.DB.prepare(`DELETE FROM sessions WHERE account_id = ? AND ${SESSION_REFERENCE} = ?`)
    .bind(session.account, requiredText(body, 'ref'))
    .run();
  return visit.json({ ok: true });
}

export async function deleteAccount(visit: Visit): Promise<Response> {
  const { session } = await changeToAccount(visit, 'fresh session');
  const { DB } = visit.env;
  await DB.batch([
    DB.prepare(`UPDATE accounts SET delete_at = ?3 WHERE id = ?1 AND ${IS_ACTIVE}`).bind(
      session.account,
      now(),
      now() + LASTS.beforeDeletion,
    ),
    ...endAllSessions(DB, session.account),
  ]);
  return goodbye(visit);
}

export async function keepAccount(visit: Visit): Promise<Response> {
  await changeByVisitor(visit, 'keep', visit.env.LIMIT_10);
  const { account } = await requireProof(visit, 'keep');
  const { meta } = await visit.env.DB.prepare(
    `UPDATE accounts SET delete_at = NULL
     WHERE id = ?1 AND delete_at > ?2 AND ${IS_NOT_BANNED}`,
  )
    .bind(account, now())
    .run();
  if (meta.changes === 0) throw new Refusal('old');
  visit.cookies.drop('proof');
  return visit.json({ to: await enter(visit, account) });
}

function goodbye(visit: Visit): Response {
  visit.cookies.drop('session', 'in', 'game', 'flow', 'proof');
  return visit.json({ to: '/' });
}
