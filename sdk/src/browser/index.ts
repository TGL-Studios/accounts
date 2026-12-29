import type { BannedView, Outcome, View } from '../view.ts';
import { plainAddress, takeOutcome } from './address.ts';
import { BanWindow } from './ban-window.ts';
import { readView } from './read-view.ts';

export type { Ban, BannedView, Outcome, Player, View } from '../view.ts';

const PATIENCE = 8000;
const USUAL_WAIT = 300_000;
const RETRY = 15_000;
const SHORTEST_WAIT = 2000;

export type AccountOptions = {
  address?: (path: string) => string;
  onChange?: (view: View, before: View | undefined) => void;
  onBan: (view: BannedView) => void;
  beforeSignOut?: () => void | Promise<void>;
  reload?: () => void;
};

const isSame = (one: View | undefined, other: View): boolean => JSON.stringify(one) === JSON.stringify(other);

export class Account {
  view: View | undefined;
  readonly outcome: Outcome | undefined;
  readonly ready: Promise<void>;
  readonly #options: AccountOptions;
  readonly #window: BanWindow;
  readonly #listening = new AbortController();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #asking: Promise<void> | undefined;
  #lastAsked = 0;
  #hasFailed = false;
  #isUrgent = false;
  #round = 0;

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

  refresh(): Promise<void> {
    this.#asking ??= this.#ask().finally(() => {
      this.#asking = undefined;
      this.#askIn(this.#isUrgent ? SHORTEST_WAIT : this.#usualWait());
      this.#isUrgent = false;
    });
    return this.#asking;
  }

  heard({ status }: { status: number }): void {
    if (status === 401 || status === 403) this.#askSoon();
  }

  signInAddress(to?: string): string {
    const { hash, pathname, search } = plainAddress();
    const address = this.#addressOf('/in');
    address.searchParams.set('to', to ?? pathname + search + hash);
    return address.href;
  }

  signIn(to?: string): void {
    location.assign(this.signInAddress(to));
  }

  async signOut(): Promise<boolean> {
    const address = this.#addressOf('/out');
    try {
      const response = await fetch(address, {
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

  close(): void {
    this.#listening.abort();
    this.#window.close();
    clearTimeout(this.#timer);
  }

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
    const address = this.#addressOf('');
    try {
      const response = await fetch(address, {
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
      const { reload } = this.#options;
      if (reload === undefined) location.reload();
      else reload();
    }
    if (!isSame(before, view)) this.#options.onChange?.(view, before);
  }
}
