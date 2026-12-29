import type { Database } from '../database';
import type { Env } from '../env';
import type { Visit } from '../http/visit';
import { isSame, keyedHash, random, secretValues, sha256 } from '../security/hashing';
import { LASTS, now } from '../settings';
import type { Client } from './clients';
import { answerAddress, type GameVisit } from './visits';

/**
 * Seals the code with the hash of the game's secret, which both sides know. The game's server can then tell a made-up
 * code by itself, so nobody can make it flood us with them. While a secret is being changed, there is a seal for each.
 */
function sealCode(env: Env, client: string, state: string): string {
  const code = random(32);
  const seals = secretValues(env.clientHashes[client] ?? '').map((key) =>
    keyedHash(key, `code:${code}:${state}`),
  );
  return [code, ...seals].join('.');
}

/** Returns the address in the game that the browser takes the code to. */
export function issueCode({ env, cookies }: Visit, game: GameVisit, account: string): string {
  const code = sealCode(env, game.client, game.state);
  env.db.run(
    `INSERT INTO codes (hash, client_id, account_id, redirect_uri, challenge, expires)
     VALUES (:hash, :client, :account, :redirectUri, :challenge, :expires)`,
    {
      hash: sha256(code),
      client: game.client,
      account,
      redirectUri: game.redirectUri,
      challenge: game.challenge,
      expires: now() + LASTS.code,
    },
  );
  cookies.drop('game');
  return answerAddress(env, game, { code });
}

type CodeRow = {
  client: string;
  account: string;
  redirectUri: string;
  challenge: string;
  expires: number;
};
type Claim = { code: string; verifier: string; redirectUri: string | null };

/** Finding the code and using it up is one step, so it can't work twice. A wrong try uses it up as well. */
export function takeCode(
  db: Database,
  client: Client,
  { code, verifier, redirectUri }: Claim,
): string | undefined {
  const taken = db.get<CodeRow>(
    `DELETE FROM codes WHERE hash = :hash
     RETURNING client_id AS client, account_id AS account, redirect_uri AS redirectUri, challenge, expires`,
    { hash: sha256(code) },
  );
  const isGood =
    taken !== undefined &&
    taken.expires > now() &&
    taken.client === client.id &&
    taken.redirectUri === redirectUri &&
    isSame(taken.challenge, sha256(verifier));
  return isGood ? taken.account : undefined;
}
