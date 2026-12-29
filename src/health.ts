import { readPort } from './config';

const { ok } = await fetch(`http://127.0.0.1:${readPort()}/account/health`, {
  headers: { 'cf-connecting-ip': '127.0.0.1' },
  signal: AbortSignal.timeout(4000),
});
if (!ok) process.exitCode = 1;
