import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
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
