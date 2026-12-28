import { findReferenced, referenceTo } from '../accounts/references';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import type { ProviderName } from '../../shared/answers';
import { changeToAccount } from './guards';

type LoginRow = { provider: ProviderName; outer_id: string };

export async function unlink(visit: Visit): Promise<Response> {
  const { body, session } = await changeToAccount(visit, 'fresh session');
  const { account } = session;
  const { DB } = visit.env;
  const login = await findReferenced<LoginRow>(
    DB.prepare('SELECT provider, outer_id FROM logins WHERE account_id = ?').bind(account),
    requiredText(body, 'ref'),
    (row) => referenceTo(account, row.provider, row.outer_id),
  );
  // The statement counts by itself, so two requests at once can't remove the last two.
  const { meta } = await DB.prepare(
    `DELETE FROM logins WHERE provider = ?1 AND outer_id = ?2 AND account_id = ?3
     AND (SELECT COUNT(*) FROM logins WHERE account_id = ?3) > 1`,
  )
    .bind(login.provider, login.outer_id, account)
    .run();
  if (meta.changes === 0) throw new Refusal('last', 409);
  return visit.json({ ok: true });
}
