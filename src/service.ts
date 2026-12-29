import type { Server, ServerOptions } from 'node:http';
import type { Env } from './env';
import type { Files } from './http/files';
import type { Answer } from './http/listener';
import { Visit } from './http/visit';
import { route } from './router';

const LAST_ANSWERS = 8000;

export function createService(env: Env, files: Files, report: (trouble: string) => void): Answer {
  return (request, ip) => {
    const visit = new Visit(request, env, ip);
    return files.answer(request, visit.url) ?? route(visit, report);
  };
}

export const SERVER_OPTIONS: ServerOptions = {
  headersTimeout: 10_000,
  requestTimeout: 10_000,
  // By default, Node looks for requests that took too long only every 30 seconds.
  connectionsCheckingInterval: 1000,
  // cloudflared keeps connections for 90 seconds, and must not use one that we just closed.
  keepAliveTimeout: 100_000,
};

export function stopWith(server: Server, close: () => void): void {
  const stop = (): void => {
    server.close(() => {
      close();
    });
    server.closeIdleConnections();
    setTimeout(() => {
      server.closeAllConnections();
    }, LAST_ANSWERS).unref();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}
