import { changeName } from '../accounts/renaming';
import { checkUsername } from '../accounts/usernames';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { LASTS, now } from '../settings';
import { changeToAccount } from './guards';

export const rename = (visit: Visit): Promise<Response> =>
  changeToAccount(visit, 'session', ({ account: id, username: oldName, namedAt }, body) => {
    const username = requiredText(body, 'username');
    checkUsername(username);
    if (username === oldName) throw new Refusal('name-same');
    const next = namedAt + LASTS.betweenRenames;
    if (next > now()) throw new Refusal('name-soon', 409, { at: next });
    changeName(visit.env.db, { id, username: oldName }, username, now());
    return visit.json({ username });
  });
