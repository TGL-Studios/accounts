import { send, sendAndGo } from './ask';

const base64url = (buffer: ArrayBuffer): string =>
  btoa(String.fromCodePoint(...new Uint8Array(buffer)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

export async function addPasskey(): Promise<void> {
  const options = await send<PublicKeyCredentialCreationOptionsJSON>('passkey/options', { purpose: 'add' });
  const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(options);
  const made = await navigator.credentials.create({ publicKey });
  if (!(made instanceof PublicKeyCredential)) return;
  const { response } = made;
  if (!(response instanceof AuthenticatorAttestationResponse)) return;
  await send('passkey/add', {
    id: made.id,
    algorithm: response.getPublicKeyAlgorithm(),
    publicKey: base64url(response.getPublicKey() ?? new ArrayBuffer()),
    clientData: base64url(response.clientDataJSON),
    authenticatorData: base64url(response.getAuthenticatorData()),
  });
}

export async function usePasskey(purpose: 'sign-in' | 'confirm'): Promise<void> {
  const options = await send<PublicKeyCredentialRequestOptionsJSON>('passkey/options', { purpose });
  const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(options);
  const used = await navigator.credentials.get({ publicKey });
  if (!(used instanceof PublicKeyCredential)) return;
  const { response } = used;
  if (!(response instanceof AuthenticatorAssertionResponse)) return;
  await sendAndGo('passkey/use', {
    id: used.id,
    clientData: base64url(response.clientDataJSON),
    authenticatorData: base64url(response.authenticatorData),
    signature: base64url(response.signature),
  });
}
