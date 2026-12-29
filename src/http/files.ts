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

type File = {
  isPage: boolean;
  content: Buffer<ArrayBuffer>;
  version: string;
  etag: string;
  headers: Readonly<Record<string, string>>;
};

function lifetimeOf({ isPage, version }: File, asked: string | null): string {
  if (isPage) return 'no-cache';
  if (asked === null) return 'public, max-age=3600';
  // Or anybody could put today's file into Cloudflare's cache under the address of the next version.
  return asked === version ? 'public, max-age=31536000, immutable' : 'no-store';
}

export class Files {
  readonly #files: ReadonlyMap<string, File>;

  constructor(folder: string) {
    this.#files = new Map(
      fileAddresses(folder).map(({ address, path }) => {
        const content = Buffer.from(readFileSync(path));
        const type = TYPES[extname(path)];
        if (type === undefined) throw new Error(`Nothing says what kind of file ${path} is.`);
        const version = versionOf(content);
        const etag = `"${version}"`;
        const headers = { ...fileHeaders(address), 'content-type': type, etag };
        return [address, { isPage: extname(path) === '.html', content, version, etag, headers }];
      }),
    );
  }

  answer(request: Request, { pathname, searchParams }: URL): Response | undefined {
    const file = this.#files.get(pathname);
    if (file === undefined || !['GET', 'HEAD'].includes(request.method)) return undefined;
    const headers = { ...file.headers, 'cache-control': lifetimeOf(file, searchParams.get('v')) };
    const isKnown = request.headers.get('if-none-match')?.replace(/^W\//u, '') === file.etag;
    return isKnown ? new Response(null, { status: 304, headers }) : new Response(file.content, { headers });
  }
}
