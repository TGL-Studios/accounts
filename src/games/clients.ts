export type Client = {
  id: string;
  name: string;
  redirectUris: readonly string[];
  /** May see which Google, Discord, and Steam accounts are linked. Only for moving old players over. */
  seesLogins: boolean;
  /** The SHA-256 hashes of its secret: one, or the new and the old one. */
  secretHashes: (env: Env) => string;
};

const CLIENTS: readonly Client[] = [
  {
    id: 'vibetropolis',
    name: 'Vibetropolis',
    redirectUris: ['https://cities.tglstudios.com/account/back/tgl'],
    seesLogins: true,
    secretHashes: (env) => env.CLIENT_VIBETROPOLIS,
  },
  {
    id: 'vibetropolis-beta',
    name: 'Vibetropolis Beta',
    redirectUris: ['https://cities.tglstudios.com/account/back/tgl-beta'],
    seesLogins: true,
    secretHashes: (env) => env.CLIENT_VIBETROPOLIS_BETA,
  },
];

/** Compared exactly. Only the stand-in also knows a game on this computer. */
export const isReturnAddress = (env: Env, { redirectUris }: Client, address: string): boolean =>
  redirectUris.includes(address) ||
  (env.LOCAL_GAME !== '' && redirectUris.some((uri) => address === env.LOCAL_GAME + new URL(uri).pathname));

export const findClient = (id: string): Client | undefined => CLIENTS.find((client) => client.id === id);

export const gameName = (clientId: string): string => findClient(clientId)?.name ?? clientId;
