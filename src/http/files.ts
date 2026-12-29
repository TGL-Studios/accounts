import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { fileAddresses } from '../../shared/addresses';
import { versionOf } from '../../shared/versions';
import { fileHeaders } from './headers';

const TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

type File = { content: Buffer<ArrayBuffer>; version: string; headers: Record<string, string> };

/** Pages ask for a version by its address, so what is there never changes. */
function lifetimeOf({ version, headers }: File, asked: string | null): string {
  if (headers['content-type']?.startsWith('text/html') === true) return 'no-cache';
  if (asked === null) return 'public, max-age=3600';
  // Otherwise anybody could put today's file into Cloudflare's cache under the address of the next version.
  return asked === version ? 'public, max-age=31536000, immutable' : 'no-store';
}

/** All files stay in memory. There are few, and nothing a visitor sends can then lead to the disk. */
export class Files {
  readonly #files: ReadonlyMap<string, File>;

  constructor(folder: string) {
    this.#files = new Map(
      fileAddresses(folder).map(({ address, path }) => {
        const content = Buffer.from(readFileSync(path));
        const type = TYPES[extname(path)];
        if (type === undefined) throw new Error(`Nothing says what kind of file ${path} is.`);
        const version = versionOf(content);
        const headers = { ...fileHeaders(address), 'content-type': type, etag: `"${version}"` };
        return [address, { content, version, headers }];
      }),
    );
  }

  /** Undefined if there is no file at this address. */
  answer(request: Request, { pathname, searchParams }: URL): Response | undefined {
    const file = this.#files.get(pathname);
    if (file === undefined || !['GET', 'HEAD'].includes(request.method)) return undefined;
    const headers = { ...file.headers, 'cache-control': lifetimeOf(file, searchParams.get('v')) };
    const isKnown = request.headers.get('if-none-match')?.replace(/^W\//u, '') === file.headers['etag'];
    return isKnown ? new Response(null, { status: 304, headers }) : new Response(file.content, { headers });
  }
}
