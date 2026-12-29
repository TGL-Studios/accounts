import { postAlert, type AlertPlace } from './post';

const PAUSE = 10 * 60 * 1000;

export class Troubles {
  readonly #counts = new Map<string, number>();
  #isWaiting = false;
  #next = 0;

  constructor(readonly place: AlertPlace) {}

  readonly report = (kind: string): void => {
    this.#counts.set(kind, (this.#counts.get(kind) ?? 0) + 1);
    if (this.#isWaiting) return;
    this.#isWaiting = true;
    setTimeout(() => void this.#post(), Math.max(0, this.#next - Date.now())).unref();
  };

  async #post(): Promise<void> {
    this.#isWaiting = false;
    this.#next = Date.now() + PAUSE;
    const lines = [...this.#counts].map(([kind, count]) => (count === 1 ? kind : `${kind} (${count} times)`));
    this.#counts.clear();
    await postAlert(this.place, lines.join(', '));
  }
}
