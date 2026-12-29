export const PROVIDER_NAMES = ['google', 'discord', 'steam'] as const;
export type ProviderName = (typeof PROVIDER_NAMES)[number];

export type Reason =
  | 'address'
  | 'banned'
  | 'full'
  | 'game'
  | 'human'
  | 'invalid_client'
  | 'last'
  | 'name-bad'
  | 'name-form'
  | 'name-same'
  | 'name-soon'
  | 'name-taken'
  | 'not-fresh'
  | 'not-yours'
  | 'old'
  | 'passkey'
  | 'provider'
  | 'request'
  | 'signed-out'
  | 'taken'
  | 'too-many'
  | 'too-often'
  | 'unavailable';

export type Next = { to: string };

export type AccountView = {
  username: string;
  renameAt: number;
  fresh: boolean;
  game: string | null;
  logins: { ref: string; provider: ProviderName; made: number }[];
  passkeys: { ref: string; device: string; made: number }[];
  sessions: { ref: string; device: string; seen: number; here: boolean }[];
  games: string[];
};

export type PendingStep =
  | { step: 'create'; provider: ProviderName; turnstile: string | null }
  | { step: 'keep'; username: string; deleteAt: number }
  | { step: 'merge'; provider: ProviderName; mine: string; other: string }
  | { step: 'banned'; until: number | null; reason: string | null };
export type PendingView = PendingStep & { game: string | null };
