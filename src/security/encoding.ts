const encoder = new TextEncoder();

export type Bytes = Uint8Array<ArrayBuffer>;

export const bytesOf = (text: string): Bytes => new Uint8Array(encoder.encode(text));

export function toBase64url(data: Uint8Array | ArrayBuffer): string {
  return new Uint8Array(data).toBase64({ alphabet: 'base64url', omitPadding: true });
}

/** Undefined for anything that isn't base64url. */
export function fromBase64url(text: string): Bytes | undefined {
  try {
    return Uint8Array.fromBase64(text, { alphabet: 'base64url' });
  } catch {
    return undefined;
  }
}
