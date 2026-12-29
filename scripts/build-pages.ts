import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { versionOf } from '../shared/versions.ts';

const FROM = 'pages';
const TO = 'public';

/** A path below the target folder, and what the file holds. */
type Output = readonly [path: string, content: Buffer];

const filesIn = async (folder: string): Promise<string[]> =>
  (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map(({ parentPath, name }) => relative(folder, join(parentPath, name)));

const namesIn = async (folder: string, extension: string): Promise<string[]> =>
  (await readdir(folder)).filter((file) => file.endsWith(extension)).map((file) => basename(file, extension));

const read = (...path: string[]): Promise<string> => readFile(join(FROM, ...path), 'utf8');

/** Replaces every {{name}}. Parts can hold other parts. */
function fill(text: string, parts: ReadonlyMap<string, string>): string {
  return text.replaceAll(/\{\{([\w-]+)\}\}/gu, (_, name: string) => {
    const part = parts.get(name);
    if (part === undefined) throw new Error(`There is no part named ${name}.`);
    return fill(part, parts);
  });
}

async function buildPage(
  name: string,
  parts: ReadonlyMap<string, string>,
  hasScript: boolean,
): Promise<Output> {
  const [, title, body] = /^<title>(.+)<\/title>\n(.+)$/su.exec(await read(`${name}.html`)) ?? [];
  if (title === undefined || body === undefined) throw new Error(`${name}.html must begin with its title.`);
  const script = hasScript ? `<script type="module" src="/${name}.js"></script>` : '';
  const page = fill(
    await read('layout.html'),
    new Map([...parts, ['title', title], ['body', body], ['script', script]]),
  );
  return [name === 'home' ? 'index.html' : `${name}.html`, Buffer.from(page)];
}

const pages = (await namesIn(FROM, '.html')).filter((name) => name !== 'layout');
const scripts = await namesIn(join(FROM, 'scripts'), '.ts');
const partNames = await namesIn(join(FROM, 'parts'), '.html');
const parts = new Map(
  await Promise.all(partNames.map(async (name) => [name, await read('parts', `${name}.html`)] as const)),
);

const bundle = await build({
  entryPoints: [
    join(FROM, 'site.css'),
    ...pages.filter((name) => scripts.includes(name)).map((name) => join(FROM, 'scripts', `${name}.ts`)),
  ],
  entryNames: '[name]',
  outdir: TO,
  write: false,
  bundle: true,
  // No shared files with changing names, because the firewall lists every file.
  splitting: false,
  format: 'esm',
  minify: true,
  target: 'es2023',
  external: ['/fonts/*'],
  logLevel: 'warning',
});

/** A new version gets a new address, so browsers can keep the old one for good. */
const versions = new Map<string, string>(
  bundle.outputFiles.map(({ path, contents }) => [`/${relative(resolve(TO), path)}`, versionOf(contents)]),
);
const withVersions = ([path, content]: Output): Output => [
  path,
  Buffer.from(
    content.toString().replaceAll(/"(\/[\w-]+\.(?:css|js))"/gu, (_, address: string) => {
      const version = versions.get(address);
      if (version === undefined) throw new Error(`Nothing was built for ${address}.`);
      return `"${address}?v=${version}"`;
    }),
  ),
];

const outputs = new Map<string, Buffer>([
  ...(await Promise.all(
    (await filesIn(join(FROM, 'static'))).map(async (path): Promise<Output> => [
      path,
      await readFile(join(FROM, 'static', path)),
    ]),
  )),
  ...(await Promise.all(pages.map((name) => buildPage(name, parts, scripts.includes(name))))).map((page) =>
    withVersions(page),
  ),
  ...bundle.outputFiles.map(({ path, contents }): Output => [
    relative(resolve(TO), path),
    Buffer.from(contents),
  ]),
]);

/** Leaves a file alone if nothing changed, because a running copy or a test may be reading it. */
async function write([path, content]: Output): Promise<void> {
  const target = join(TO, path);
  const old = await readFile(target).catch(() => null);
  if (old?.equals(content) === true) return;
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, content);
}

await mkdir(TO, { recursive: true });
const left = (await filesIn(TO)).filter((path) => !outputs.has(path));
await Promise.all([
  ...[...outputs].map((output) => write(output)),
  ...left.map((path) => rm(join(TO, path))),
]);
