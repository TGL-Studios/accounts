import { LASTS } from '../settings';

const LIFETIMES = {
  session: LASTS.session,
  in: LASTS.session,
  game: LASTS.gameVisit,
  flow: LASTS.flow,
  proof: LASTS.proof,
} as const;

export type CookieName = keyof typeof LIFETIMES;

const NEEDED_FOR_ANOTHER_TRY = ['game', 'proof'] as const;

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

  undo(): void {
    this.#written.clear();
    for (const name of NEEDED_FOR_ANOTHER_TRY) this.#dropped.delete(name);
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
