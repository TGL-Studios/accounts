import { readFileSync } from 'node:fs';
import { createServer as createPlainServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { ban, lookUp, unban } from '../admin/actions';
import { Database } from '../src/database';
import type { Env } from '../src/env';
import { Door } from '../src/http/door';
import { Files } from '../src/http/files';
import { parseObject } from '../src/http/json';
import { createListener } from '../src/http/listener';
import { migrate } from '../src/migrate';
import { Limits } from '../src/security/limits';
import { createService, SERVER_OPTIONS, stopWith } from '../src/service';
import { now } from '../src/settings';
import { LOCAL_CONFIG } from './config';
import { FakeProviders } from './providers';

const PEOPLE = [
  { name: 'Ann', id: '76561198000000001' },
  { name: 'Bob', id: '76561198000000002' },
  { name: 'Cam', id: '76561198000000003' },
];

const { PORT: port = '8787', TLS_FILES: tls, LOCAL_GAME: localGame = LOCAL_CONFIG.localGame } = process.env;
const origin = `${tls === undefined ? 'http' : 'https'}://localhost:${port}`;

const providers = new FakeProviders('localhost');
globalThis.fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> =>
  providers.answer(new Request(input, init));

const db = new Database(':memory:');
migrate(db, 'migrations');
const env: Env = { ...LOCAL_CONFIG, localGame, origin, db, limits: new Limits() };
const report = (trouble: string): void => {
  console.warn(trouble);
};
const service = createService(env, new Files('public'), report);

/** Instead of the provider's own page: one link for each person who could be signing in. */
function choosePerson(to: string): Response {
  const links = PEOPLE.map(({ name, id }) => {
    const query = new URLSearchParams({ to, id });
    return `<p><a href="/stand-in/as?${query.toString()}">${name}</a></p>`;
  });
  const page = `<!doctype html><title>Stand-in</title><h1>${new URL(to).hostname}</h1>${links.join('')}`;
  return new Response(page, { headers: { 'content-type': 'text/html' } });
}

/** `/stand-in/ban?name=Bob&seconds=60&reason=Cheating`, for good without seconds, and `/stand-in/unban?name=Bob`. */
function changeBan({ pathname, searchParams }: URL): Response {
  const found = lookUp(db, searchParams.get('name') ?? '');
  if (found.state !== 'used') return new Response('Nobody has this name.', { status: 404 });
  const seconds = searchParams.get('seconds');
  const until = seconds === null ? null : now() + Number(seconds);
  if (pathname === '/stand-in/unban') unban(db, found.account.id);
  else ban(db, found.account.id, until, searchParams.get('reason'));
  return new Response('Done.');
}

async function answer(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const { pathname, searchParams } = url;
  const to = searchParams.get('to') ?? '';
  if (pathname === '/stand-in') return choosePerson(to);
  if (pathname === '/stand-in/as')
    return Response.redirect(providers.signsIn(to, searchParams.get('id') ?? ''), 303);
  if (pathname === '/stand-in/ban' || pathname === '/stand-in/unban') return changeBan(url);
  const response = await service(request);
  if (pathname !== '/account/start' || !response.ok) return response;
  const next = parseObject(await response.text());
  const query = new URLSearchParams({ to: String(next?.['to']) });
  return Response.json({ to: `/stand-in?${query.toString()}` }, response);
}

const listener = createListener(origin, new Door(report), answer);
const server =
  tls === undefined
    ? createPlainServer(SERVER_OPTIONS, listener)
    : createSecureServer(
        { ...SERVER_OPTIONS, key: readFileSync(`${tls}/key.pem`), cert: readFileSync(`${tls}/cert.pem`) },
        listener,
      );
stopWith(server, () => {
  db.close();
});
server.listen(Number(port), () => {
  console.log(origin);
});
