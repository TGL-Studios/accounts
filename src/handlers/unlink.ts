import type { ProviderName } from '../../shared/answers';
import { findReferenced, referenceTo } from '../accounts/references';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { changeToAccount } from './guards';

type LoginRow = { provider: ProviderName; outerId: string };

export const unlink = (visit: Visit): Promise<Response> =>
  changeToAccount(visit, 'fresh session', ({ account }, body) => {
    const { db } = visit.env;
    const logins = db.all<LoginRow>(
      'SELECT provider, outer_id AS outerId FROM logins WHERE account_id = :account',
      { account },
    );
    const { provider, outerId } = findReferenced(logins, requiredText(body, 'ref'), (row) =>
      referenceTo(account, row.provider, row.outerId),
    );
    if (logins.length === 1) throw new Refusal('last', 409);
    db.run('DELETE FROM logins WHERE provider = :provider AND outer_id = :outerId', { provider, outerId });
    return visit.json({ ok: true });
  });
