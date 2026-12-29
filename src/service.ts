import type { Server, ServerOptions } from 'node:http';
import type { Env } from './env';
import type { Files } from './http/files';
import { Visit } from './http/visit';
import { route } from './router';

const LAST_ANSWERS = 8000;

/** Answers with a file, or with what the code says. */
export function createService(
  env: Env,
  files: Files,
  report: (trouble: string) => void,
): (request: Request) => Response | Promise<Response> {
  return (request) => {
    const visit = new Visit(request, env);
    return files.answer(request, visit.url) ?? route(visit, report);
  };
}

export const SERVER_OPTIONS: ServerOptions = {
  headersTimeout: 10_000,
  requestTimeout: 10_000,
  /** Without this, Node only looks every 30 seconds, and slow requests stay for that long. */
  connectionsCheckingInterval: 1000,
  /** Longer than the 90 seconds of cloudflared, so that it never sends something into a connection we just closed. */
  keepAliveTimeout: 100_000,
};

/** Lets the answers that are on their way arrive, and then ends. */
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
