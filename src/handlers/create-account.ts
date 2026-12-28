import { startSession } from '../accounts/sessions';
import { checkUsername, usernameKey } from '../accounts/usernames';
import { batchOrRefuse } from '../database';
import { Refusal } from '../http/refusal';
import { requiredText, type Visit } from '../http/visit';
import { random } from '../security/hashing';
import { requireHuman } from '../security/turnstile';
import { now, today } from '../settings';
import { changeByVisitor, requireProof } from './guards';

export async function createAccount(visit: Visit): Promise<Response> {
  const { env } = visit;
  const body = await changeByVisitor(visit, 'create', env.LIMIT_10);
  const { provider, outerId } = await requireProof(visit, 'create');
  const username = requiredText(body, 'username');
  checkUsername(username);
  await requireHuman(env, body['human']);

  const account = random(16);
  const key = usernameKey(username);
  const time = now();
  const { day, expires } = today();
  await batchOrRefuse(
    env.DB,
    [
      env.DB.prepare(
        `INSERT INTO counters (key, count, expires) VALUES (?1, 1, ?2)
         ON CONFLICT (key) DO UPDATE SET count = CASE WHEN count < ?3 THEN count + 1 END`,
      ).bind(`new:${day}`, expires, env.NEW_ACCOUNTS_A_DAY),
      env.DB.prepare(
        `INSERT INTO names (key, account_id, held_until) VALUES (?1, ?2, NULL)
         ON CONFLICT (key) DO UPDATE SET account_id = excluded.account_id, held_until = NULL
         WHERE names.held_until <= ?3`,
      ).bind(key, account, time),
      env.DB.prepare(
        `INSERT INTO accounts (id, username, made)
         VALUES (?1, (SELECT ?2 FROM names WHERE key = ?3 AND account_id = ?1), ?4)`,
      ).bind(account, username, key, time),
      env.DB.prepare('INSERT INTO logins (provider, outer_id, account_id, made) VALUES (?, ?, ?, ?)').bind(
        provider,
        outerId,
        account,
        time,
      ),
      ...(await startSession(visit, account)),
    ],
    {
      'accounts.username': new Refusal('name-taken', 409),
      'counters.count': new Refusal('full', 503),
      // Somebody else, or another tab, was faster with the same sign-in.
      'logins.': new Refusal('old'),
    },
  );
  visit.cookies.drop('proof');
  return visit.json({ to: '/second' });
}
