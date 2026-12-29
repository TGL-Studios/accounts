import type { DatabaseSync } from 'node:sqlite';
import type { GameCallbacks, Log } from './game.ts';
import type { Client } from './service.ts';

export type Options = {
  client: Client;
  origin: string;
  returnPath: string;
  database: DatabaseSync;
  game: GameCallbacks;
  basePath?: string;
  service?: string;
  log?: (message: string) => void;
};

export type ReadyOptions = Required<Omit<Options, 'log'>> & { log: Log };

const isLocal = ({ hostname }: URL): boolean => ['localhost', '127.0.0.1', '[::1]'].includes(hostname);

function originFrom(name: string, value: string): string {
  const url = URL.parse(value);
  if (url?.origin !== value) throw new TypeError(`${name} must look like https://example.com`);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal(url))) {
    throw new TypeError(`${name} must start with https://, except on this computer`);
  }
  return value;
}

function pathFrom(name: string, value: string): string {
  if (!/^(?:\/[\w.~-]+)+$/u.test(value)) throw new TypeError(`${name} must be a plain path like /account`);
  return value;
}

export function readOptions(options: Options): ReadyOptions {
  const { client, database, game } = options;
  if (!/^[\w-]+$/u.test(client.id)) throw new TypeError('client.id has characters that no client ID has');
  if (client.secret === '') throw new TypeError('client.secret is missing');
  const basePath = pathFrom('basePath', options.basePath ?? '/account');
  const returnPath = pathFrom('returnPath', options.returnPath);
  if ([basePath, `${basePath}/in`, `${basePath}/out`].includes(returnPath)) {
    throw new TypeError('returnPath is already used for something else');
  }
  const write =
    options.log ??
    ((line: string): void => {
      console.error(line);
    });
  return {
    client,
    database,
    game,
    basePath,
    returnPath,
    origin: originFrom('origin', options.origin),
    service: originFrom('service', options.service ?? 'https://account.tglstudios.com'),
    log: (what, error): void => {
      write(`TGL accounts: ${what}: ${error instanceof Error ? error.message : String(error)}`);
    },
  };
}
