import { tellGames } from '../accounts/changes';
import { usernameKey } from '../accounts/usernames';
import { batchOrRefuse, IS_ACTIVE } from '../database';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { LASTS, MOST, now, today } from '../settings';
import { changeToAccount, requireProof } from './guards';

export async function merge(visit: Visit): Promise<Response> {
  const { body, session } = await changeToAccount(visit, 'fresh session');
  const keep = requiredText(body, 'keep');
  if (keep !== 'mine' && keep !== 'other') throw new Refusal('request');
  const proof = await requireProof(visit, 'merge');
  if (proof.session !== session.hash) throw new Refusal('old');

  const { DB } = visit.env;
  const { account: mine, username: myName } = session;
  const { other } = proof;
  const otherName = await DB.prepare('SELECT username FROM accounts WHERE id = ?')
    .bind(other)
    .first<string>('username');
  if (otherName === null) throw new Refusal('old');
  const [kept, dropped] = keep === 'mine' ? [myName, otherName] : [otherName, myName];

  const time = now();
  const { day, expires } = today();
  // Both accounts are still active under these names, and the proved sign-in still belongs to the other one.
  const stillHolds = `
    (SELECT COUNT(*) FROM accounts WHERE ${IS_ACTIVE}
       AND ((id = ?3 AND username = ?4) OR (id = ?5 AND username = ?6))) = 2
    AND EXISTS (SELECT 1 FROM logins WHERE provider = ?7 AND outer_id = ?8 AND account_id = ?5)`;
  await batchOrRefuse(
    DB,
    [
      DB.prepare(
        `INSERT INTO counters (key, count, expires) VALUES (?1, CASE WHEN ${stillHolds} THEN 1 END, ?9)
         ON CONFLICT (key) DO UPDATE SET count = CASE WHEN count < ?10 THEN count + 1 END`,
      ).bind(
        `merge:${mine}:${day}`,
        time,
        mine,
        myName,
        other,
        otherName,
        proof.provider,
        proof.outerId,
        expires,
        MOST.mergesPerDay,
      ),
      // Before the games of the other account are added, because those hear about it through "merged".
      ...(kept === myName ? [] : [tellGames(DB, mine, 'renamed', { username: kept })]),
      tellGames(DB, other, 'merged', { into: mine, username: kept }),
      DB.prepare('UPDATE logins SET account_id = ? WHERE account_id = ?').bind(mine, other),
      DB.prepare('UPDATE passkeys SET account_id = ? WHERE account_id = ?').bind(mine, other),
      DB.prepare(
        `INSERT INTO account_clients (account_id, client_id, first)
         SELECT ?, client_id, first FROM account_clients WHERE account_id = ? ON CONFLICT DO NOTHING`,
      ).bind(mine, other),
      DB.prepare('UPDATE names SET account_id = ?, held_until = NULL WHERE key = ?').bind(
        mine,
        usernameKey(kept),
      ),
      DB.prepare('UPDATE names SET account_id = ?, held_until = ? WHERE key = ?').bind(
        mine,
        time + LASTS.heldName,
        usernameKey(dropped),
      ),
      DB.prepare('UPDATE accounts SET username = ? WHERE id = ?').bind(kept, mine),
      // Its sessions, codes, and list of games go with it.
      DB.prepare('DELETE FROM accounts WHERE id = ?').bind(other),
    ],
    { 'counters.count': new Refusal('old', 409) },
  );
  visit.cookies.drop('proof');
  return visit.json({ to: '/' });
}
