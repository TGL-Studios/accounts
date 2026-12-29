import type { Outcome } from '../view.ts';

const LONGEST = 500;

export class Pages {
  readonly #origin: string;
  readonly #ours: readonly string[];

  constructor(origin: string, ours: readonly string[]) {
    this.#origin = origin;
    this.#ours = ours;
  }

  at(to: string | null | undefined): URL {
    const home = new URL('/', this.#origin);
    if (typeof to !== 'string' || !to.startsWith('/') || to.length > LONGEST) return home;
    // Even a path can lead elsewhere, such as //example.com.
    const page = URL.parse(to, this.#origin);
    if (page?.origin !== this.#origin || page.username !== '' || page.password !== '') return home;
    const isOurs = this.#ours.some((path) => page.pathname === path || page.pathname.startsWith(`${path}/`));
    return isOurs ? home : page;
  }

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
