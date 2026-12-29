import type { Env } from '../env';
import { parseObject } from '../http/json';
import { Refusal } from '../http/refusal';
import { fromBase64url, toBase64url } from '../security/encoding';
import { digest, isSame } from '../security/hashing';
import { isSignedBy, readPublicKey } from './algorithms';

const PERSON_PRESENT = 0x01;
const PERSON_VERIFIED = 0x04;
const HOLDS_NEW_KEY = 0x40;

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

type Checked = { clientData: Buffer; authenticatorData: Buffer; flags: number; counter: number };

function checkClientData(env: Env, clientData: Buffer, type: Ceremony, challenge: string): void {
  const said = parseObject(clientData.toString());
  const isOurQuestion =
    said?.['type'] === type &&
    typeof said['challenge'] === 'string' &&
    isSame(said['challenge'], challenge) &&
    said['origin'] === env.origin &&
    said['crossOrigin'] !== true;
  if (!isOurQuestion) throw new Refusal('passkey');
}

function checkCeremony(env: Env, signed: Signed, type: Ceremony, challenge: string): Checked {
  const clientData = decode(signed.clientData);
  checkClientData(env, clientData, type, challenge);

  const authenticatorData = decode(signed.authenticatorData);
  if (authenticatorData.byteLength < COUNTER_AT + 4) throw new Refusal('passkey');
  const flags = authenticatorData.readUInt8(FLAGS_AT);
  const isPersonHere = (flags & PERSON_PRESENT) !== 0 && (flags & PERSON_VERIFIED) !== 0;
  const isForUs = authenticatorData.subarray(0, FLAGS_AT).equals(digest(relyingParty(env)));
  if (!isPersonHere || !isForUs) throw new Refusal('passkey');
  return { clientData, authenticatorData, flags, counter: authenticatorData.readUInt32BE(COUNTER_AT) };
}

export function verifyNewPasskey(env: Env, passkey: NewPasskey, challenge: string): number {
  const { authenticatorData, flags, counter } = checkCeremony(env, passkey, 'webauthn.create', challenge);
  if ((flags & HOLDS_NEW_KEY) === 0 || authenticatorData.byteLength <= ID_AT) throw new Refusal('passkey');
  const idLength = authenticatorData.readUInt16BE(ID_LENGTH_AT);
  const id = authenticatorData.subarray(ID_AT, ID_AT + idLength);
  if (idLength === 0 || toBase64url(id) !== passkey.id) throw new Refusal('passkey');
  readPublicKey(passkey.algorithm, decode(passkey.publicKey));
  return counter;
}

export function verifyPasskeyUse(
  env: Env,
  use: PasskeyUse,
  challenge: string,
  stored: StoredPasskey,
): number {
  const { clientData, authenticatorData, counter } = checkCeremony(env, use, 'webauthn.get', challenge);
  const data = Buffer.concat([authenticatorData, digest(clientData)]);
  const isGood = isSignedBy(stored.algorithm, decode(stored.publicKey), decode(use.signature), data);
  // Synced passkeys always say 0. For all others, a number that doesn't grow means there's a copy.
  const isCopy = (counter !== 0 || stored.counter !== 0) && counter <= stored.counter;
  if (!isGood || isCopy) throw new Refusal('passkey');
  return counter;
}
