import type { Log } from './game.ts';
import type { Players } from './players.ts';
import { ServiceError } from './service-error.ts';
import type { Service } from './service.ts';

const USUAL_WAIT = 300_000;
const FIRST_RETRY = 5000;
const BETWEEN_PAGES = 2500;
const LONGEST_WAIT = 3_600_000;

const spread = (wait: number): number => wait * (0.9 + Math.random() * 0.2);

type Options = { service: Service; players: Players; log: Log };

export class Reader {
  readonly #options: Options;
  #timer: NodeJS.Timeout | undefined;
  #isAsking = false;
  #isClosed = false;
  #failures = 0;
  #lastTrouble = '';
  #lastAsked = 0;
  #notBefore = 0;

  constructor(options: Options) {
    this.#options = options;
    this.#askIn(0);
  }

  hurry(): void {
    if (this.#isAsking) return;
    this.#askIn(Math.max(0, this.#lastAsked + FIRST_RETRY - Date.now(), this.#notBefore - Date.now()));
  }

  close(): void {
    this.#isClosed = true;
    clearTimeout(this.#timer);
  }

  #askIn(wait: number): void {
    clearTimeout(this.#timer);
    if (this.#isClosed) return;
    this.#timer = setTimeout(() => void this.#round(), wait);
    this.#timer.unref();
  }

  async #round(): Promise<void> {
    this.#isAsking = true;
    this.#lastAsked = Date.now();
    const wait = await this.#ask();
    this.#isAsking = false;
    this.#askIn(wait);
  }

  async #ask(): Promise<number> {
    const { service, players } = this.#options;
    try {
      players.tidy();
      const known = players.position;
      const news = await service.readNews(known);
      if (this.#isClosed) return 0;
      players.apply(known, news);
      this.#failures = 0;
      this.#lastTrouble = '';
      const isMore = news.more || (news.reset && known.after > 0);
      return isMore ? BETWEEN_PAGES : spread(USUAL_WAIT);
    } catch (error) {
      return this.#waitAfter(error);
    }
  }

  #waitAfter(error: unknown): number {
    if (this.#isClosed) return 0;
    const trouble = String(error);
    if (trouble !== this.#lastTrouble) this.#options.log('reading the changes failed', error);
    this.#lastTrouble = trouble;
    const backOff = spread(Math.min(FIRST_RETRY * 2 ** this.#failures, USUAL_WAIT));
    this.#failures += 1;
    const asked = error instanceof ServiceError ? error.retryAfter * 1000 : 0;
    const wait = Math.max(backOff, Math.min(asked, LONGEST_WAIT));
    if (asked > 0) this.#notBefore = Date.now() + wait;
    return wait;
  }
}
