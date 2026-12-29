import { SESSION_REFERENCE } from '../accounts/references';
import { endAllSessions, endSession } from '../accounts/sessions';
import { enter } from '../accounts/standing';
import { IS_NOT_BANNED } from '../database';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { LASTS, now } from '../settings';
import { changeBySession, changeByVisitor, changeToAccount, requireProof } from './guards';

export async function signOut(visit: Visit): Promise<Response> {
  await changeByVisitor(visit, 'sign-out');
  const token = visit.cookies.get('session');
  if (token !== undefined) endSession(visit.env.db, token);
  return goodbye(visit);
}

export async function signOutEverywhere(visit: Visit): Promise<Response> {
  await changeBySession(visit, ({ account }) => {
    endAllSessions(visit.env.db, account);
  });
  return goodbye(visit);
}

export const signOutDevice = (visit: Visit): Promise<Response> =>
  changeBySession(visit, ({ account }, body) => {
    visit.env.db.run(`DELETE FROM sessions WHERE account_id = :account AND ${SESSION_REFERENCE} = :ref`, {
      account,
      ref: requiredText(body, 'ref'),
    });
    return visit.json({ ok: true });
  });

export async function deleteAccount(visit: Visit): Promise<Response> {
  await changeToAccount(visit, 'fresh session', ({ account }) => {
    const { db } = visit.env;
    db.run('UPDATE accounts SET delete_at = :deleteAt WHERE id = :account', {
      account,
      deleteAt: now() + LASTS.beforeDeletion,
    });
    endAllSessions(db, account);
  });
  return goodbye(visit);
}

export async function keepAccount(visit: Visit): Promise<Response> {
  await changeByVisitor(visit, 'keep', 30);
  const { account } = requireProof(visit, 'keep');
  const { db } = visit.env;
  const to = db.transaction(() => {
    // Also a little too late, as long as the hourly job hasn't deleted it yet.
    const kept = db.run(
      `UPDATE accounts SET delete_at = NULL WHERE id = :account AND delete_at IS NOT NULL AND ${IS_NOT_BANNED}`,
      { account, now: now() },
    );
    if (kept === 0) throw new Refusal('old');
    return enter(visit, account);
  });
  visit.cookies.drop('proof');
  return visit.json({ to });
}

/** Only once it is stored. Otherwise a failure would leave sessions that this browser no longer knows about. */
function goodbye(visit: Visit): Response {
  visit.cookies.drop('session', 'in', 'game', 'flow', 'proof');
  return visit.json({ to: '/' });
}
