import { LASTS } from '../settings';

const LIFETIMES = {
  session: LASTS.session,
  /** The page reads this one to know whether asking for the account makes sense. It proves nothing. */
  in: LASTS.session,
  game: LASTS.gameVisit,
  flow: LASTS.flow,
  proof: LASTS.proof,
} as const;

export type CookieName = keyof typeof LIFETIMES;

export class Cookies {
  readonly #received = new Map<string, string>();
  readonly #written = new Map<CookieName, string>();
  readonly #dropped = new Set<CookieName>();

  constructor(header: string | null) {
    for (const pair of (header ?? '').split(';')) {
      const [name = '', ...value] = pair.trim().split('=');
      this.#received.set(name, value.join('='));
    }
  }

  get(name: CookieName): string | undefined {
    return this.#received.get(`__Host-${name}`);
  }

  set(name: CookieName, value: string): void {
    this.#dropped.delete(name);
    this.#written.set(name, value);
  }

  drop(...names: CookieName[]): void {
    for (const name of names) {
      this.#written.delete(name);
      this.#dropped.add(name);
    }
  }

  /** After a failure nothing was stored, so no new cookie may go out, and an unfinished visit has to go on. */
  undo(): void {
    this.#written.clear();
    this.#dropped.delete('game');
    this.#dropped.delete('proof');
  }

  headers(): string[] {
    return [
      ...[...this.#written].map(([name, value]) => line(name, value, LIFETIMES[name])),
      ...[...this.#dropped].map((name) => line(name, '', 0)),
    ];
  }
}

function line(name: CookieName, value: string, seconds: number): string {
  const hidden = name === 'in' ? '' : ' HttpOnly;';
  return `__Host-${name}=${value}; Path=/; Secure;${hidden} SameSite=Lax; Max-Age=${seconds}`;
}
