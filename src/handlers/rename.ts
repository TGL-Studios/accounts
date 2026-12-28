import { changeName } from '../accounts/renaming';
import { checkUsername } from '../accounts/usernames';
import { batchOrRefuse } from '../database';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { LASTS, now } from '../settings';
import { changeToAccount } from './guards';

export async function rename(visit: Visit): Promise<Response> {
  const { body, session } = await changeToAccount(visit, 'session');
  const { account, username: oldName, namedAt } = session;
  const newName = requiredText(body, 'username');
  checkUsername(newName);
  if (newName === oldName) throw new Refusal('name-same');

  const { DB } = visit.env;
  const time = now();
  await batchOrRefuse(
    DB,
    changeName(DB, {
      account,
      oldName,
      newName,
      changedBefore: time - LASTS.betweenRenames,
      changedAt: time,
    }),
    {
      'accounts.named_at': new Refusal('name-soon', 409, { at: namedAt + LASTS.betweenRenames }),
      'accounts.username': new Refusal('name-taken', 409),
    },
  );
  return visit.json({ username: newName });
}
