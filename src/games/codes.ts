import type { Database } from '../database';
import type { Visit } from '../http/visit';
import { isSame, keyedHash, random, sha256, type Keys } from '../security/hashing';
import { LASTS, now } from '../settings';
import type { Client, ClientId } from './clients';
import { answerAddress, type GameVisit } from './visits';

// The game knows this hash as well, so it can tell a made-up code without asking us.
function sealCode(clientHashes: Keys, state: string): string {
  const code = random(32);
  const seals = clientHashes.map((hash) => keyedHash(hash, `code:${code}:${state}`));
  return [code, ...seals].join('.');
}

export function issueCode({ env, cookies }: Visit, game: GameVisit, account: string): string {
  const code = sealCode(env.clientHashes[game.client], game.state);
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
  client: ClientId;
  account: string;
  redirectUri: string;
  challenge: string;
  expires: number;
};
type Claim = { code: string; verifier: string; redirectUri: string | null };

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
