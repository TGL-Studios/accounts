import { parseObject } from '../http/json';
import { Refusal } from '../http/refusal';
import { bytesOf, fromBase64url, toBase64url, type Bytes } from '../security/encoding';
import { digest, isSame } from '../security/hashing';
import { importPublicKey, isSignedBy } from './algorithms';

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
export type StoredPasskey = { algorithm: number; public_key: string; counter: number };

export const relyingParty = (env: Env): string => new URL(env.ORIGIN).hostname;

function decode(text: string): Bytes {
  const bytes = fromBase64url(text);
  if (bytes === undefined) throw new Refusal('passkey');
  return bytes;
}

async function checkCeremony(
  env: Env,
  signed: Signed,
  type: Ceremony,
  challenge: string,
): Promise<{ clientData: Bytes; authenticatorData: Bytes; flags: number; counter: number }> {
  const clientData = decode(signed.clientData);
  const said = parseObject(new TextDecoder().decode(clientData)) ?? {};
  const isOurQuestion =
    said['type'] === type &&
    typeof said['challenge'] === 'string' &&
    isSame(said['challenge'], challenge) &&
    said['origin'] === env.ORIGIN &&
    said['crossOrigin'] !== true;

  const authenticatorData = decode(signed.authenticatorData);
  const flags = authenticatorData[FLAGS_AT] ?? 0;
  const party = toBase64url(await digest(bytesOf(relyingParty(env))));
  const isOurDeviceAnswer =
    authenticatorData.byteLength >= COUNTER_AT + 4 &&
    isSame(toBase64url(authenticatorData.slice(0, FLAGS_AT)), party) &&
    (flags & PERSON_PRESENT) !== 0 &&
    (flags & PERSON_VERIFIED) !== 0;

  if (!isOurQuestion || !isOurDeviceAnswer) throw new Refusal('passkey');
  const counter = new DataView(authenticatorData.buffer).getUint32(COUNTER_AT);
  return { clientData, authenticatorData, flags, counter };
}

/** Returns its counter. */
export async function verifyNewPasskey(env: Env, passkey: NewPasskey, challenge: string): Promise<number> {
  const { authenticatorData, flags, counter } = await checkCeremony(
    env,
    passkey,
    'webauthn.create',
    challenge,
  );
  if ((flags & HOLDS_NEW_KEY) === 0 || authenticatorData.byteLength <= ID_AT) throw new Refusal('passkey');
  const idLength = new DataView(authenticatorData.buffer).getUint16(ID_LENGTH_AT);
  const id = authenticatorData.slice(ID_AT, ID_AT + idLength);
  if (idLength === 0 || toBase64url(id) !== passkey.id) throw new Refusal('passkey');
  await importPublicKey(passkey.algorithm, decode(passkey.publicKey));
  return counter;
}

/** Returns the new counter. */
export async function verifyPasskeyUse(
  env: Env,
  use: PasskeyUse,
  challenge: string,
  stored: StoredPasskey,
): Promise<number> {
  const { clientData, authenticatorData, counter } = await checkCeremony(env, use, 'webauthn.get', challenge);
  const data = new Uint8Array([...authenticatorData, ...(await digest(clientData))]);
  const isGood = await isSignedBy(stored.algorithm, decode(stored.public_key), decode(use.signature), data);
  // Synced passkeys always say 0. For the others, a number that doesn't grow means there's a copy.
  const isCopy = (counter !== 0 || stored.counter !== 0) && counter <= stored.counter;
  if (!isGood || isCopy) throw new Refusal('passkey');
  return counter;
}
