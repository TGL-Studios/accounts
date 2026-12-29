import { createServer } from 'node:http';

/** Where localGame in the stand-in sends players back to. */
createServer((_, response) => {
  response.end('The game');
}).listen(Number(process.env['PORT']), '127.0.0.1');
