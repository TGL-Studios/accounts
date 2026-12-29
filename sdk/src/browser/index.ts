import type { BannedView, Outcome, View } from '../view.ts';
import { plainAddress, takeOutcome } from './address.ts';
import { BanWindow } from './ban-window.ts';
import { readView } from './read-view.ts';

export type { Ban, BannedView, Outcome, Player, View } from '../view.ts';

const PATIENCE = 8000;
const USUAL_WAIT = 300_000;
const RETRY = 15_000;
/** However often the game reports a refusal, its server isn't asked more often than this. */
const SHORTEST_WAIT = 2000;

export type AccountOptions = {
  /** Where the game's server answers `''`, `'/in'`, and `'/out'`. For games that need more in the address. */
  address?: (path: string) => string;
  /**
   * Whenever something about the player is different, also in another tab. `before` is undefined for the first answer.
   * Compare the IDs: they change when someone else signs in, and when two accounts become one.
   */
  onChange?: (view: View, before: View | undefined) => void;
  /** Stop the game and end its connections. The ban window opens by itself. */
  onBan: (view: BannedView) => void;
  /** Work that has to be done before a banned player is signed out. It gets a few seconds. */
  beforeSignOut?: () => void | Promise<void>;
  /** For games that have to do something before the page goes away. */
  reload?: () => void;
};

const isSame = (one: View | undefined, other: View): boolean => JSON.stringify(one) === JSON.stringify(other);

/** TGL accounts on a game's page. It only ever asks the game's own server. */
export class Account {
  /** Who the server last said is here. It stays while the server can't be reached. */
  view: View | undefined;
  /** How signing in went, if the player is just back from it. */
  readonly outcome: Outcome | undefined;
  /** When the server has answered for the first time, or couldn't. */
  readonly ready: Promise<void>;
  readonly #options: AccountOptions;
  readonly #window: BanWindow;
  readonly #listening = new AbortController();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #asking: Promise<void> | undefined;
  #lastAsked = 0;
  #hasFailed = false;
  /** Something happened while the server was already being asked. */
  #isUrgent = false;
  /** Counts the sign-outs. An answer from before one is out of date. */
  #round = 0;

  /** Create it before the game listens for keys and pointers, so that the ban window can keep them from the game. */
  constructor(options: AccountOptions) {
    this.#options = options;
    this.outcome = takeOutcome();
    this.#window = new BanWindow(() => this.#leaveBan());
    const { signal } = this.#listening;
    document.addEventListener(
      'visibilitychange',
      () => {
        if (!document.hidden) this.#askSoon();
      },
      { signal },
    );
    globalThis.addEventListener(
      'pageshow',
      (event) => {
        if (event.persisted) this.#askSoon();
      },
      { signal },
    );
    this.ready = this.refresh();
  }

  /** Asks the server who is here. */
  refresh(): Promise<void> {
    this.#asking ??= this.#ask().finally(() => {
      this.#asking = undefined;
      this.#askIn(this.#isUrgent ? SHORTEST_WAIT : this.#usualWait());
      this.#isUrgent = false;
    });
    return this.#asking;
  }

  /** Tell it about every 401 and 403 from the game's server. The player was signed out or banned in the meantime. */
  heard({ status }: { status: number }): void {
    if (status === 401 || status === 403) this.#askSoon();
  }

  /** `to` is the page in the game to go on to, or this one. */
  signInAddress(to?: string): string {
    const { hash, pathname, search } = plainAddress();
    const address = this.#addressOf('/in');
    address.searchParams.set('to', to ?? pathname + search + hash);
    return address.href;
  }

  signIn(to?: string): void {
    location.assign(this.signInAddress(to));
  }

  /** Returns false if the server couldn't be reached. Then the player is still signed in. */
  async signOut(): Promise<boolean> {
    try {
      const response = await fetch(this.#addressOf('/out'), {
        method: 'POST',
        signal: AbortSignal.timeout(PATIENCE),
      });
      if (!response.ok) return false;
    } catch {
      return false;
    }
    this.#round += 1;
    this.#take({ canSignIn: this.view?.canSignIn ?? true, state: 'signed-out' });
    return true;
  }

  /** Ends all of it, for a game that never leaves its page. */
  close(): void {
    this.#listening.abort();
    this.#window.close();
    clearTimeout(this.#timer);
  }

  /** The game may no longer be able to do its part, and that must not keep a banned player signed in. */
  async #leaveBan(): Promise<boolean> {
    const { beforeSignOut } = this.#options;
    const { promise: tooLong, resolve } = Promise.withResolvers<void>();
    setTimeout(resolve, PATIENCE);
    try {
      await Promise.race([beforeSignOut?.(), tooLong]);
    } catch (error) {
      reportError(error);
    }
    return this.signOut();
  }

  #askSoon(): void {
    if (this.#asking === undefined) this.#askIn(Math.max(0, this.#lastAsked + SHORTEST_WAIT - Date.now()));
    else this.#isUrgent = true;
  }

  #askIn(wait: number): void {
    clearTimeout(this.#timer);
    if (this.#listening.signal.aborted) return;
    this.#timer = setTimeout(() => {
      // A hidden page asks when it is looked at again, unless its game has just been refused.
      if (!document.hidden || wait <= SHORTEST_WAIT) void this.refresh();
    }, wait);
  }

  #usualWait(): number {
    if (this.#hasFailed) return RETRY;
    if (this.view?.state !== 'banned' || this.view.until === null) return USUAL_WAIT;
    // Its clock and ours may differ, so the end of a ban can need more than one question.
    const untilOver = this.view.until * 1000 - Date.now() + 1000;
    return Math.min(Math.max(untilOver, RETRY), USUAL_WAIT);
  }

  #addressOf(path: string): URL {
    const { address = (rest: string): string => `/account${rest}` } = this.#options;
    return new URL(address(path), location.href);
  }

  async #ask(): Promise<void> {
    this.#lastAsked = Date.now();
    const round = this.#round;
    const view = await this.#load();
    this.#hasFailed = view === undefined;
    if (view !== undefined && round === this.#round && !this.#listening.signal.aborted) this.#take(view);
  }

  async #load(): Promise<View | undefined> {
    try {
      const response = await fetch(this.#addressOf(''), {
        cache: 'no-store',
        signal: AbortSignal.timeout(PATIENCE),
      });
      return response.ok ? readView(await response.json()) : undefined;
    } catch {
      return undefined;
    }
  }

  #take(view: View): void {
    const before = this.view;
    this.view = view;
    if (view.state === 'banned') {
      this.#window.show(view);
      if (before?.state !== 'banned') this.#options.onBan(view);
    } else if (before?.state === 'banned') {
      // The game was stopped, so it starts from the beginning.
      const { reload } = this.#options;
      if (reload === undefined) location.reload();
      else reload();
    }
    if (!isSame(before, view)) this.#options.onChange?.(view, before);
  }
}
