import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

export type FileAddress = { address: string; path: string };

/** Every file, and the address the browser asks for it with: /privacy for privacy.html. */
export const fileAddresses = (folder: string): FileAddress[] =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map(({ parentPath, name }) => join(parentPath, name))
    .map((path) => ({ path, address: `/${relative(folder, path).replace(/(?:index)?\.html$/u, '')}` }))
    .toSorted((one, other) => one.address.localeCompare(other.address));
