export const toBase64url = (data: Uint8Array): string => Buffer.from(data).toString('base64url');

// Node skips over whatever isn't base64url instead of refusing it.
export function fromBase64url(text: string): Buffer | undefined {
  const bytes = Buffer.from(text, 'base64url');
  return bytes.toString('base64url') === text ? bytes : undefined;
}
