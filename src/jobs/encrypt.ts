import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

/** Packs a file, and encrypts it so that only the owner of the private key can open it. */
export async function encrypt(from: string, to: string, recipient: string): Promise<void> {
  const age = spawn('age', ['-r', recipient], { stdio: ['pipe', 'pipe', 'ignore'] });
  await Promise.all([
    once(age, 'close'),
    pipeline(createReadStream(from), createGzip(), age.stdin),
    pipeline(age.stdout, createWriteStream(to, { mode: 0o600 })),
  ]);
  if (age.exitCode !== 0) throw new Error('The backup could not be encrypted.');
}
