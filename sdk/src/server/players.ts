import type { DatabaseSync } from 'node:sqlite';
import type { News, Position, Welcome } from '../contract.ts';
import { Changes } from './changes.ts';
import { type GameCallbacks, type Log, requireDone } from './game.ts';
import { KnownAccounts } from './known-accounts.ts';
import { Moves } from './moves.ts';
import { type Session, Sessions } from './sessions.ts';
import { Tables } from './tables.ts';

type Exchange = (known: Position) => Promise<Required<Welcome>>;

/** Everything about players that is kept in the game's database. */
export class Players {
  readonly #game: GameCallbacks;
  readonly #tables: Tables;
  readonly #sessions: Sessions;
  readonly #moves: Moves;
  readonly #accounts: KnownAccounts;
  readonly #changes: Changes;

  constructor(database: DatabaseSync, game: GameCallbacks, log: Log) {
    this.#game = game;
    this.#tables = new Tables(database);
    this.#sessions = new Sessions(this.#tables);
    this.#moves = new Moves(this.#tables, game, log);
    this.#accounts = new KnownAccounts(this.#tables, this.#sessions, this.#moves);
    this.#changes = new Changes({ tables: this.#tables, accounts: this.#accounts, game, log });
  }

  get position(): Position {
    return this.#changes.position;
  }

  session(token: string | undefined): Session | undefined {
    return this.#sessions.get(token);
  }

  /** Returns false if there was nothing to extend. */
  extend(token: string | undefined, session: Session | undefined): token is string {
    if (token === undefined || session === undefined || session.ban !== undefined) return false;
    return this.#sessions.extend(token, session);
  }

  signOut(token: string | undefined): void {
    this.#sessions.end(token);
  }

  apply(asked: Position, news: News): void {
    this.#changes.apply(asked, news);
    this.#moves.run();
  }

  tidy(): void {
    this.#moves.run();
    this.#sessions.tidy();
  }

  /** Returns the new session's token, or undefined if a change has already ended it. */
  async signIn(exchange: Exchange, oldToken: string | undefined): Promise<string | undefined> {
    const token = await this.#changes.duringSignIn(async () => {
      const known = this.position;
      const welcome = await exchange(known);
      // Also merges, so what an old account had is there before the player arrives.
      this.apply(known, welcome.news);
      return this.#enter(welcome, oldToken);
    });
    this.#moves.run();
    return this.session(token) === undefined ? undefined : token;
  }

  #enter({ account, at, logins, news }: Required<Welcome>, oldToken: string | undefined): string {
    const { id, username } = account;
    return this.#tables.transaction(() => {
      this.#accounts.welcome(account, at);
      requireDone(this.#game.arrive?.({ id, username }, logins), 'arrive');
      this.#sessions.end(oldToken);
      const token = this.#sessions.start(id, at);
      this.#changes.catchUp(id, news);
      return token;
    });
  }
}
