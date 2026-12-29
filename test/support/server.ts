import { once } from 'node:events';
import {
  createServer,
  request as ask,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { onTestFinished } from 'vitest';
import type { Env } from '../../src/env';
import { Door } from '../../src/http/door';
import { Files } from '../../src/http/files';
import { createListener } from '../../src/http/listener';
import { createService, SERVER_OPTIONS } from '../../src/service';
import { ORIGIN } from './environment';

type Sent = { method?: string; ip?: string; body?: string; headers?: Record<string, string> };
type Reply = { status: number; headers: IncomingHttpHeaders; body: string };
export type RunningServer = {
  server: Server;
  reported: string[];
  send: (path: string, sent?: Sent) => Promise<Reply>;
};

/** The whole service on a port of its own, until the test is over. */
export async function startServer(env: Env): Promise<RunningServer> {
  const reported: string[] = [];
  const report = (trouble: string): void => {
    reported.push(trouble);
  };
  const service = createService(env, new Files('test/files'), report);
  const server = createServer(SERVER_OPTIONS, createListener(ORIGIN, new Door(report), service));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;

  const send: RunningServer['send'] = async (path, sent = {}) => {
    const { method = 'GET', ip = '203.0.113.1', body = '', headers = {} } = sent;
    const asked = ask({ port, path, method, headers: { 'cf-connecting-ip': ip, ...headers } });
    asked.end(body);
    const [answer] = (await once(asked, 'response')) as [IncomingMessage];
    const parts: Buffer[] = await answer.toArray();
    return {
      status: answer.statusCode ?? 0,
      headers: answer.headers,
      body: Buffer.concat(parts).toString(),
    };
  };
  return { server, reported, send };
}
