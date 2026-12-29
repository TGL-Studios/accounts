import type { Change, News, Position } from '../contract.ts';
import type { GameCallbacks, Log } from './game.ts';
import type { KnownAccounts } from './known-accounts.ts';
import type { Tables } from './tables.ts';

const ENDS_CONNECTIONS = new Set<Change['kind']>(['banned', 'signed_out', 'merged', 'deleted']);

/** `fresh` includes changes about players who haven't signed in here yet. */
type Taken = { fresh: Change[]; applied: Change[] };
const NOTHING: Taken = { fresh: [], applied: [] };

type Options = { tables: Tables; accounts: KnownAccounts; game: GameCallbacks; log: Log };

/** Applies the service's list of changes. */
export class Changes {
  readonly #tables: Tables;
  readonly #accounts: KnownAccounts;
  readonly #game: GameCallbacks;
  readonly #log: Log;
  /** What came in while someone was signing in. */
  #recent: Change[] = [];
  #signingIn = 0;

  constructor({ tables, accounts, game, log }: Options) {
    this.#tables = tables;
    this.#accounts = accounts;
    this.#game = game;
    this.#log = log;
  }

  get position(): Position {
    return this.#tables.get<Position>('SELECT feed, after FROM tgl_feed') ?? { feed: '', after: 0 };
  }

  /** `asked` is the position that the service was asked with. Other news may have come in since. */
  apply(asked: Position, news: News): void {
    const { fresh, applied } = this.#tables.transaction(() => this.#take(asked, news));
    if (this.#signingIn > 0) this.#recent.push(...fresh);
    const ended = applied.filter(({ kind }) => ENDS_CONNECTIONS.has(kind)).map(({ account }) => account);
    for (const id of new Set(ended)) this.#disconnect(id);
  }

  /** Remembers what is applied during a sign-in, for `catchUp`. */
  async duringSignIn<Result>(work: () => Promise<Result>): Promise<Result> {
    this.#signingIn += 1;
    try {
      return await work();
    } finally {
      this.#signingIn -= 1;
      if (this.#signingIn === 0) this.#recent = [];
    }
  }

  /**
   * The answer to a sign-in can be older than the news we have by now. A ban in between would be lost, because it came
   * before we knew the player, or because the sign-in lifts it. Needs a transaction around it.
   */
  catchUp(account: string, { feed, last }: News): void {
    if (this.position.feed !== feed) throw new Error('the service was restored in the meantime');
    const missed = this.#recent.filter((change) => change.account === account && change.seq > last);
    for (const change of missed) this.#accounts.apply(change);
  }

  #take(asked: Position, news: News): Taken {
    const known = this.position;
    const isCurrent = asked.feed === known.feed && asked.after === known.after;
    if (news.reset) {
      if (isCurrent) this.#startOver(news.feed);
      return NOTHING;
    }
    const isAnotherList = news.feed !== known.feed;
    const fits = isAnotherList ? isCurrent && asked.after === 0 : asked.after <= known.after;
    if (!fits) return NOTHING;
    const fresh = news.changes.filter(({ seq }) => seq > known.after);
    const applied = fresh.filter((change) => this.#accounts.apply(change));
    this.#moveTo({ feed: news.feed, after: Math.max(known.after, news.last) });
    return { fresh, applied };
  }

  #startOver(feed: string): void {
    this.#recent = [];
    this.#moveTo({ feed, after: 0 });
  }

  #moveTo({ feed, after }: Position): void {
    this.#tables.run('UPDATE tgl_feed SET feed = :feed, after = :after', { feed, after });
  }

  #disconnect(id: string): void {
    try {
      this.#game.disconnect(id);
    } catch (error) {
      this.#log('disconnect failed', error);
    }
  }
}
