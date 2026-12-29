import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { newFolder, testEnv } from './support/environment';
import { startServer } from './support/server';

const NAME = '20261228T180000Z.sqlite.gz.age';

it('gives the newest backup, whole, only to whoever has the token', async () => {
  const folder = newFolder();
  const content = 'x'.repeat(3_000_000);
  writeFileSync(join(folder, '20261227T180000Z.sqlite.gz.age'), 'older');
  writeFileSync(join(folder, NAME), content);
  const { send } = await startServer(testEnv({ backupFolder: folder, backupToken: 'backup-token' }));
  const fetchWith = (authorization: string): ReturnType<typeof send> =>
    send('/account/backup', { headers: { authorization } });

  const { status, headers, body } = await fetchWith('Bearer backup-token');
  expect([status, body === content]).toEqual([200, true]);
  expect(headers).toMatchObject({
    'content-length': String(content.length),
    'content-disposition': `attachment; filename="${NAME}"`,
    'last-modified': 'Mon, 28 Dec 2026 18:00:00 GMT',
    'cache-control': 'no-store',
  });
  for (const wrong of ['', 'Bearer', 'Bearer wrong', 'backup-token'])
    expect((await fetchWith(wrong)).status).toBe(404);
});

it('takes no notice of a visitor who leaves in the middle', async () => {
  const folder = newFolder();
  writeFileSync(join(folder, NAME), 'x'.repeat(30_000_000));
  const { server, reported } = await startServer(testEnv({ backupFolder: folder, backupToken: 'token' }));
  const { port } = server.address() as AddressInfo;
  const log = vi.spyOn(console, 'error').mockReturnValue();
  const [request] = await Promise.all([
    once(server, 'request') as Promise<[unknown, ServerResponse]>,
    leaveEarly(port),
  ]);
  await vi.waitFor(() => {
    expect(request[1].destroyed).toBe(true);
  });
  expect([reported, log.mock.calls]).toEqual([[], []]);
});

async function leaveEarly(port: number): Promise<void> {
  const socket = connect(port, '127.0.0.1');
  socket.write(
    'GET /account/backup HTTP/1.1\r\nHost: x\r\ncf-connecting-ip: 203.0.113.1\r\nAuthorization: Bearer token\r\n\r\n',
  );
  await once(socket, 'data');
  socket.destroy();
}
