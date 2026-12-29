import { createServer } from 'node:http';

createServer((_, response) => {
  response.end('The game');
}).listen(Number(process.env['PORT']), '127.0.0.1');
