import type { Outcome } from '../view.ts';

const LONGEST = 500;

/** Addresses in the game that a player can be sent to. */
export class Pages {
  readonly #origin: string;
  readonly #ours: readonly string[];

  /** `ours` are the paths that this package answers. Going on to one of them could start the next sign-in. */
  constructor(origin: string, ours: readonly string[]) {
    this.#origin = origin;
    this.#ours = ours;
  }

  /** The page that was asked for, if it is one of the game's. The whole address, because a path like //example.com leads elsewhere. */
  at(to: string | null | undefined): URL {
    const home = new URL('/', this.#origin);
    if (typeof to !== 'string' || !to.startsWith('/') || to.length > LONGEST) return home;
    const page = URL.parse(to, this.#origin);
    if (page?.origin !== this.#origin || page.username !== '' || page.password !== '') return home;
    const isOurs = this.#ours.some((path) => page.pathname === path || page.pathname.startsWith(`${path}/`));
    return isOurs ? home : page;
  }

  /** Leaves the rest of the query as the game wrote it. */
  withOutcome(to: string | undefined, outcome: Outcome): URL {
    const page = this.at(to);
    const others = page.search
      .slice(1)
      .split('&')
      .filter((part) => part !== '' && !/^signed(?:=|$)/u.test(part));
    page.search = [...others, `signed=${outcome}`].join('&');
    return page;
  }
}
