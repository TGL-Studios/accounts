/** Keeps memory bounded. Only an attack from countless addresses gets here. */
const MOST_KEYS = 200_000;

/** Counts for a while, and then starts over for everybody at once. */
export class Window {
  #ends = 0;
  readonly #counts = new Map<string, number>();

  constructor(readonly seconds: number) {}

  count(key: string): number {
    const time = Date.now();
    // When it is full it also starts over. Turning away new keys would let an attacker lock out everybody else.
    if (time >= this.#ends || this.#counts.size >= MOST_KEYS) {
      this.#counts.clear();
      this.#ends = time + this.seconds * 1000;
    }
    const count = (this.#counts.get(key) ?? 0) + 1;
    this.#counts.set(key, count);
    return count;
  }
}
