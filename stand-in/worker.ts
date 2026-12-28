import worker from '../src/index';
import { FakeProviders } from './providers';

const PEOPLE = [
  { name: 'Ann', id: '76561198000000001' },
  { name: 'Bob', id: '76561198000000002' },
  { name: 'Cam', id: '76561198000000003' },
];

const providers = new FakeProviders('localhost');
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
  providers.answer(new Request(input, init));

/** Instead of the provider's own page: one link for each person who could be signing in. */
function choosePerson(to: string): Response {
  const links = PEOPLE.map(({ name, id }) => {
    const query = new URLSearchParams({ to, id });
    return `<p><a href="/stand-in/as?${query.toString()}">${name}</a></p>`;
  });
  const page = `<!doctype html><title>Stand-in</title><h1>${new URL(to).hostname}</h1>${links.join('')}`;
  return new Response(page, { headers: { 'content-type': 'text/html' } });
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const to = searchParams.get('to') ?? '';
    if (pathname === '/stand-in') return choosePerson(to);
    if (pathname === '/stand-in/as') {
      return Response.redirect(providers.signsIn(to, searchParams.get('id') ?? ''), 303);
    }
    const response = await worker.fetch(request, env);
    if (pathname !== '/account/start' || !response.ok) return response;
    const answer = await response.json<{ to: string }>();
    const query = new URLSearchParams({ to: answer.to });
    return Response.json({ to: `/stand-in?${query.toString()}` }, response);
  },
} satisfies ExportedHandler<Env>;
