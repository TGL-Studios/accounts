import { readdirSync } from 'node:fs';

/** Every address that is served from a file, as the browser asks for it. */
export function fileAddresses(folder = 'public'): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== '_headers')
    .map(({ parentPath, name }) => `${parentPath}/${name}`.slice(folder.length))
    .map((path) => path.replace(/(index)?\.html$/u, ''))
    .toSorted((one, other) => one.localeCompare(other));
}
