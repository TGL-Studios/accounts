import type { ChangeData, ChangeKind, Login, News, Position } from '../contract.ts';

const PAGE = 200;

export type Account = {
  id: string;
  username: string;
  logins: Login[];
  games: string[];
  isBanned: boolean;
  bannedUntil: number | null;
};
type StoredChange = { seq: number; game: string; account: string; kind: ChangeKind; at: number };
export type Code = {
  client: string;
  account: string;
  redirectUri: string;
  challenge: string;
  expires: number;
};

export type StandInClient = {
  id: string;
  secrets: string[];
  returnAddress: string;
  seesLogins?: boolean;
};

export type State = {
  feed: string;
  seq: number;
  accounts: Account[];
  changes: StoredChange[];
};

export type World = {
  readonly origin: string;
  readonly clients: StandInClient[];
  readonly codes: Map<string, Code>;
  username: string | undefined;
  state: State;
};

export const now = (): number => Math.floor(Date.now() / 1000);

export const newState = (): State => ({ feed: crypto.randomUUID(), seq: 0, accounts: [], changes: [] });

export const isBanned = (account: Account): boolean =>
  account.isBanned && (account.bannedUntil === null || account.bannedUntil > now());

export function findAccount(state: State, username: string): Account | undefined {
  const name = username.toLowerCase();
  return state.accounts.find((account) => account.username.toLowerCase() === name);
}

export function addAccount(state: State, username: string): Account {
  if (!/^\w{3,20}$/u.test(username)) throw new TypeError(`${username} can't be a username`);
  const account: Account = {
    id: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url'),
    username,
    logins: [],
    games: [],
    isBanned: false,
    bannedUntil: null,
  };
  state.accounts.push(account);
  return account;
}

export function tellGames<Kind extends ChangeKind>(
  state: State,
  account: Account,
  kind: Kind,
  data: ChangeData[Kind],
): void {
  for (const game of account.games) {
    state.seq += 1;
    state.changes.push({ ...data, seq: state.seq, game, account: account.id, kind, at: now() });
  }
}

export function readNews(
  state: State,
  game: string,
  known: Position,
): Omit<News, 'changes'> & { changes: object[] } {
  const { feed, seq } = state;
  const isAnotherList = (known.after > 0 && known.feed !== feed) || known.after > seq;
  if (isAnotherList) return { feed, reset: true, last: 0, more: false, changes: [] };
  const waiting = state.changes.filter((change) => change.game === game && change.seq > known.after);
  const next = waiting[PAGE];
  return {
    feed,
    reset: false,
    last: next === undefined ? seq : next.seq - 1,
    more: next !== undefined,
    changes: waiting.slice(0, PAGE).map(({ game: _game, ...change }) => change),
  };
}
