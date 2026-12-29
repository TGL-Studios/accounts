import { tellGames, updateMerges } from '../accounts/changes';
import { countToday } from '../accounts/entries';
import type { Session } from '../accounts/sessions';
import { usernameKey } from '../accounts/usernames';
import { IS_ACTIVE, type Database } from '../database';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import type { Sealed } from '../security/sealing';
import { LASTS, MOST, now } from '../settings';
import { changeToAccount, requireProof } from './guards';

type MergeProof = Extract<Sealed['proof'], { step: 'merge' }>;

export const merge = (visit: Visit): Promise<Response> =>
  changeToAccount(visit, 'fresh session', (session, body) => {
    const { db } = visit.env;
    const keep = requiredText(body, 'keep');
    if (keep !== 'mine' && keep !== 'other') throw new Refusal('request');
    const proof = requireProof(visit, 'merge');
    const otherName = findOtherName(db, session, proof);
    if (otherName === undefined) throw new Refusal('old', 409);
    if (!countToday(db, `merge:${session.account}`, MOST.mergesPerDay)) throw new Refusal('too-many', 429);

    const names = { mine: session.username, other: otherName };
    moveAll(db, { mine: session.account, other: proof.other }, names, keep);
    visit.cookies.drop('proof');
    return visit.json({ to: '/' });
  });

/** Undefined if the other account is no longer active, or the proved sign-in no longer belongs to it. */
const findOtherName = (
  db: Database,
  { hash, account }: Session,
  { session, provider, outerId, other }: MergeProof,
): string | undefined =>
  session !== hash || other === account
    ? undefined
    : db.get<{ username: string }>(
        `SELECT username FROM accounts JOIN logins ON account_id = id
         WHERE id = :other AND provider = :provider AND outer_id = :outerId AND ${IS_ACTIVE}`,
        { other, provider, outerId, now: now() },
      )?.username;

type Two = { mine: string; other: string };

function moveAll(db: Database, ids: Two, names: Two, keep: keyof Two): void {
  const { mine, other } = ids;
  const kept = names[keep];
  const dropped = names[keep === 'mine' ? 'other' : 'mine'];
  // Before the games of the other account are added, because those hear about it through "merged".
  if (keep === 'other') tellGames(db, mine, 'renamed', { username: kept });
  tellGames(db, other, 'merged', { into: mine, username: kept });
  for (const id of [mine, other]) updateMerges(db, id, { into: mine, username: kept });

  db.run('UPDATE logins SET account_id = :mine WHERE account_id = :other', ids);
  db.run('UPDATE passkeys SET account_id = :mine WHERE account_id = :other', ids);
  db.run(
    `INSERT INTO account_clients (account_id, client_id, first)
     SELECT :mine, client_id, first FROM account_clients WHERE account_id = :other ON CONFLICT DO NOTHING`,
    ids,
  );
  // Also its old names, so that nobody loses the right to take one back.
  db.run('UPDATE names SET account_id = :mine WHERE account_id = :other', ids);
  db.run('UPDATE names SET held_until = :until WHERE key = :key', {
    key: usernameKey(dropped),
    until: now() + LASTS.heldName,
  });
  db.run('UPDATE accounts SET username = :kept WHERE id = :mine', { kept, mine });
  // Its sessions, codes, and list of games go with it.
  db.run('DELETE FROM accounts WHERE id = :other', { other });
}
