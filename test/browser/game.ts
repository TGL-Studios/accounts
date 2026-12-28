import { createServer } from 'node:http';

/** Where LOCAL_GAME in wrangler.jsonc sends players back to. */
createServer((_, response) => {
  response.end('The game');
}).listen(3000, '127.0.0.1');
