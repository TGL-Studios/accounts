import { createHash } from 'node:crypto';

/** For the address of a file, so that a new version gets a new address. */
export const versionOf = (content: Uint8Array): string =>
  createHash('sha256').update(content).digest('hex').slice(0, 12);
