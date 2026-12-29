import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// As strict as a game's rules can be.
const RULES = "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; base-uri 'none'";
const HTML = `<!doctype html><html lang="en"><title>Game</title><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/game.css"><body><h1>A city</h1><input><button>Build</button><script type="module" src="/page.js"></script>`;
const CSS = `body { margin: 0; min-height: 200vh; background: #35603f; color: #fff; font-family: Verdana, sans-serif; text-transform: uppercase }`;

/** Serves the game's page. Everything under /account goes to `answer`. */
export async function openSite(
  port: number,
  answer: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<Server> {
  const entryPoints = [fileURLToPath(new URL('page.ts', import.meta.url))];
  const { outputFiles } = await build({ entryPoints, bundle: true, format: 'esm', write: false });
  const files: Record<string, [string, string]> = {
    '/page.js': ['text/javascript', outputFiles[0]?.text ?? ''],
    '/game.css': ['text/css', CSS],
  };
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://here');
    if (pathname.startsWith('/account')) {
      answer(request, response);
      return;
    }
    const [type, text] = files[pathname] ?? ['text/html', HTML];
    response.writeHead(200, { 'Content-Type': type, 'Content-Security-Policy': RULES }).end(text);
  });
  server.listen(port, 'localhost');
  await once(server, 'listening');
  return server;
}

export function closeSite(server: Server): void {
  server.closeAllConnections();
  server.close();
}
