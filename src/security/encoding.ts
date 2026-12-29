export const toBase64url = (data: Uint8Array): string => Buffer.from(data).toString('base64url');

/** Undefined for anything that isn't exactly base64url, because Node reads over what it doesn't know. */
export function fromBase64url(text: string): Buffer | undefined {
  const bytes = Buffer.from(text, 'base64url');
  return bytes.toString('base64url') === text ? bytes : undefined;
}
