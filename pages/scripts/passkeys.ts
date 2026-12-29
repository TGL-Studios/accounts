import { Refused, send, sendAndGo } from './ask';

const base64url = (buffer: ArrayBuffer): string =>
  btoa(String.fromCodePoint(...new Uint8Array(buffer)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

function responseOf<Response extends AuthenticatorResponse>(
  credential: Credential | null,
  type: new () => Response,
): { id: string; response: Response } {
  const isPasskey = credential instanceof PublicKeyCredential;
  if (!isPasskey || !(credential.response instanceof type)) throw new Refused('passkey');
  return { id: credential.id, response: credential.response };
}

export async function addPasskey(): Promise<void> {
  const options = await send<PublicKeyCredentialCreationOptionsJSON>('passkey/options', { purpose: 'add' });
  const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(options);
  const made = responseOf(
    await navigator.credentials.create({ publicKey }),
    AuthenticatorAttestationResponse,
  );
  const key = made.response.getPublicKey();
  if (key === null) throw new Refused('passkey');
  await send('passkey/add', {
    id: made.id,
    algorithm: made.response.getPublicKeyAlgorithm(),
    publicKey: base64url(key),
    clientData: base64url(made.response.clientDataJSON),
    authenticatorData: base64url(made.response.getAuthenticatorData()),
  });
}

export async function usePasskey(purpose: 'sign-in' | 'confirm'): Promise<void> {
  const options = await send<PublicKeyCredentialRequestOptionsJSON>('passkey/options', { purpose });
  const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(options);
  const { id, response } = responseOf(
    await navigator.credentials.get({ publicKey }),
    AuthenticatorAssertionResponse,
  );
  await sendAndGo('passkey/use', {
    id,
    clientData: base64url(response.clientDataJSON),
    authenticatorData: base64url(response.authenticatorData),
    signature: base64url(response.signature),
  });
}
