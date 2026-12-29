import type { Env } from '../env';

/** Its secret is only known as a hash, in the file client-<id> among our secrets. */
export type Client = {
  id: string;
  name: string;
  redirectUris: readonly string[];
  /** May see which Google, Discord, and Steam accounts are linked. Only for moving old players over. */
  seesLogins: boolean;
};

export const CLIENTS: readonly Client[] = [
  {
    id: 'cities',
    name: 'Cities',
    redirectUris: ['https://cities.tglstudios.com/account/back/tgl'],
    seesLogins: true,
  },
  {
    id: 'cities-beta',
    name: 'Cities Beta',
    redirectUris: ['https://cities.tglstudios.com/account/back/tgl-beta'],
    seesLogins: true,
  },
];

/** Compared exactly. Only the stand-in also knows a game on this computer. */
export const isReturnAddress = (
  { localGame }: Pick<Env, 'localGame'>,
  { redirectUris }: Client,
  address: string,
): boolean =>
  redirectUris.includes(address) ||
  (localGame !== '' && redirectUris.some((uri) => address === localGame + new URL(uri).pathname));

export const findClient = (id: string): Client | undefined => CLIENTS.find((client) => client.id === id);

export const gameName = (clientId: string): string => findClient(clientId)?.name ?? clientId;
