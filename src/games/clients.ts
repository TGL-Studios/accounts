import type { Env } from '../env';

export type ClientId = 'cities' | 'cities-beta';

export type Client = {
  id: ClientId;
  name: string;
  redirectUris: readonly string[];
};

export const CLIENTS: Readonly<Record<ClientId, Client>> = {
  cities: {
    id: 'cities',
    name: 'Cities',
    redirectUris: ['https://cities.tglstudios.com/account/back/tgl'],
  },
  'cities-beta': {
    id: 'cities-beta',
    name: 'Cities Beta',
    redirectUris: ['https://cities.tglstudios.com/account/back/tgl-beta'],
  },
};

export const isClientId = (text: string): text is ClientId => Object.hasOwn(CLIENTS, text);

export const isReturnAddress = (
  { localGame }: Pick<Env, 'localGame'>,
  { redirectUris }: Client,
  address: string,
): boolean =>
  redirectUris.includes(address) ||
  (localGame !== undefined && redirectUris.some((uri) => address === localGame + new URL(uri).pathname));
