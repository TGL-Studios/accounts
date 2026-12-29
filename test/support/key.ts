import type { webcrypto } from 'node:crypto';
import { fromBase64url, toBase64url } from '../../src/security/encoding';
import { digest, random } from '../../src/security/hashing';
import { ORIGIN } from './environment';

export type Kind = 'es256' | 'ed25519' | 'rs256';
const HOW = {
  es256: { alg: -7, make: { name: 'ECDSA', namedCurve: 'P-256' }, sign: { name: 'ECDSA', hash: 'SHA-256' } },
  ed25519: { alg: -8, make: { name: 'Ed25519' }, sign: { name: 'Ed25519' } },
  rs256: {
    alg: -257,
    make: {
      name: 'RSASSA-PKCS1-v1_5',
      hash: 'SHA-256',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
    },
    sign: { name: 'RSASSA-PKCS1-v1_5' },
  },
} as const;

function toDer(raw: Uint8Array): Uint8Array {
  const int = (part: Uint8Array): number[] => {
    let n = [...part];
    while (n.length > 1 && n[0] === 0) n = n.slice(1);
    if ((n[0] ?? 0) > 127) n = [0, ...n];
    return [2, n.length, ...n];
  };
  const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
  return new Uint8Array([0x30, body.length, ...body]);
}

export class Key {
  readonly id = random(20);
  counter = 0;
  flags = 0x05;
  origin = ORIGIN;
  host = new URL(ORIGIN).hostname;
  type = 'webauthn.get';
  /** Said in what the browser signs, like a frame on another site would. */
  more: Record<string, unknown> = {};
  holdsNewKey = true;
  constructor(
    readonly kind: Kind,
    readonly pair: webcrypto.CryptoKeyPair,
  ) {}
  static make = async (kind: Kind = 'es256'): Promise<Key> =>
    new Key(
      kind,
      (await crypto.subtle.generateKey(HOW[kind].make, true, ['sign', 'verify'])) as webcrypto.CryptoKeyPair,
    );

  #auth(flags: number, rest: number[] = []): Uint8Array<ArrayBuffer> {
    const counter = new Uint8Array(4);
    new DataView(counter.buffer).setUint32(0, this.counter);
    return new Uint8Array([...digest(this.host), flags, ...counter, ...rest]);
  }

  async create(challenge: unknown): Promise<Record<string, unknown>> {
    const id = fromBase64url(this.id) ?? Buffer.alloc(0);
    const spki = await crypto.subtle.exportKey('spki', this.pair.publicKey);
    return {
      id: this.id,
      algorithm: HOW[this.kind].alg,
      publicKey: toBase64url(new Uint8Array(spki)),
      clientData: toBase64url(
        Buffer.from(
          JSON.stringify({ type: 'webauthn.create', challenge, origin: this.origin, ...this.more }),
        ),
      ),
      authenticatorData: toBase64url(
        this.#auth(this.flags | (this.holdsNewKey ? 0x40 : 0), [
          ...new Uint8Array(16),
          0,
          id.length,
          ...id,
          0xa0,
        ]),
      ),
    };
  }

  async use(
    challenge: unknown,
  ): Promise<{ id: string; clientData: string; authenticatorData: string; signature: string }> {
    const client = Buffer.from(
      JSON.stringify({ type: this.type, challenge, origin: this.origin, ...this.more }),
    );
    const auth = this.#auth(this.flags);
    const raw = new Uint8Array(
      await crypto.subtle.sign(
        HOW[this.kind].sign,
        this.pair.privateKey,
        new Uint8Array([...auth, ...digest(client)]),
      ),
    );
    return {
      id: this.id,
      clientData: toBase64url(client),
      authenticatorData: toBase64url(auth),
      signature: toBase64url(this.kind === 'es256' ? toDer(raw) : raw),
    };
  }

  async cose(): Promise<Uint8Array<ArrayBuffer>> {
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', this.pair.publicKey));
    return new Uint8Array([
      0xa5,
      1,
      2,
      3,
      0x26,
      0x20,
      1,
      0x21,
      0x58,
      32,
      ...raw.slice(1, 33),
      0x22,
      0x58,
      32,
      ...raw.slice(33),
    ]);
  }
}
