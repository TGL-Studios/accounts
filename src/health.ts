import { env, exit } from 'node:process';

/** Run by the container to see if the server still answers. */
const address = `http://127.0.0.1:${env['PORT'] ?? '8080'}/account/health`;
const answer = await fetch(address, { signal: AbortSignal.timeout(4000) }).catch(() => null);
exit(answer?.ok === true ? 0 : 1);
