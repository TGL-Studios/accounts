import type { Env } from '../env';
import { parseObject } from '../http/json';
import { Refusal } from '../http/refusal';
import { fromBase64url, toBase64url } from '../security/encoding';
import { digest, isSame, sha256 } from '../security/hashing';
import { isSignedBy, readPublicKey } from './algorithms';

const PERSON_PRESENT = 0x01;
const PERSON_VERIFIED = 0x04;
const HOLDS_NEW_KEY = 0x40;

/** Byte positions in the authenticator data. */
const FLAGS_AT = 32;
const COUNTER_AT = 33;
const ID_LENGTH_AT = 53;
const ID_AT = 55;

type Ceremony = 'webauthn.create' | 'webauthn.get';
type Signed = { clientData: string; authenticatorData: string };
export type NewPasskey = Signed & { id: string; publicKey: string; algorithm: number };
export type PasskeyUse = Signed & { signature: string };
export type StoredPasskey = { algorithm: number; publicKey: string; counter: number };

export const relyingParty = (env: Env): string => new URL(env.origin).hostname;

function decode(text: string): Buffer {
  const bytes = fromBase64url(text);
  if (bytes === undefined) throw new Refusal('passkey');
  return bytes;
}

function checkCeremony(
  env: Env,
  signed: Signed,
  type: Ceremony,
  challenge: string,
): { clientData: Buffer; authenticatorData: Buffer; flags: number; counter: number } {
  const clientData = decode(signed.clientData);
  const said = parseObject(clientData.toString()) ?? {};
  const isOurQuestion =
    said['type'] === type &&
    typeof said['challenge'] === 'string' &&
    isSame(said['challenge'], challenge) &&
    said['origin'] === env.origin &&
    said['crossOrigin'] !== true;

  const authenticatorData = decode(signed.authenticatorData);
  const flags = authenticatorData[FLAGS_AT] ?? 0;
  const party = sha256(relyingParty(env));
  const isOurDeviceAnswer =
    authenticatorData.byteLength >= COUNTER_AT + 4 &&
    isSame(toBase64url(authenticatorData.subarray(0, FLAGS_AT)), party) &&
    (flags & PERSON_PRESENT) !== 0 &&
    (flags & PERSON_VERIFIED) !== 0;

  if (!isOurQuestion || !isOurDeviceAnswer) throw new Refusal('passkey');
  return { clientData, authenticatorData, flags, counter: authenticatorData.readUInt32BE(COUNTER_AT) };
}

/** Returns its counter. */
export function verifyNewPasskey(env: Env, passkey: NewPasskey, challenge: string): number {
  const { authenticatorData, flags, counter } = checkCeremony(env, passkey, 'webauthn.create', challenge);
  if ((flags & HOLDS_NEW_KEY) === 0 || authenticatorData.byteLength <= ID_AT) throw new Refusal('passkey');
  const idLength = authenticatorData.readUInt16BE(ID_LENGTH_AT);
  const id = authenticatorData.subarray(ID_AT, ID_AT + idLength);
  if (idLength === 0 || toBase64url(id) !== passkey.id) throw new Refusal('passkey');
  readPublicKey(passkey.algorithm, decode(passkey.publicKey));
  return counter;
}

/** Returns the new counter. */
export function verifyPasskeyUse(
  env: Env,
  use: PasskeyUse,
  challenge: string,
  stored: StoredPasskey,
): number {
  const { clientData, authenticatorData, counter } = checkCeremony(env, use, 'webauthn.get', challenge);
  const data = Buffer.concat([authenticatorData, digest(clientData)]);
  const isGood = isSignedBy(stored.algorithm, decode(stored.publicKey), decode(use.signature), data);
  // Synced passkeys always say 0. For the others, a number that doesn't grow means there's a copy.
  const isCopy = (counter !== 0 || stored.counter !== 0) && counter <= stored.counter;
  if (!isGood || isCopy) throw new Refusal('passkey');
  return counter;
}
