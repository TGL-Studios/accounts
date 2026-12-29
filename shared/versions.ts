import { createHash } from 'node:crypto';

export const versionOf = (content: Uint8Array): string =>
  createHash('sha256').update(content).digest('hex').slice(0, 12);
