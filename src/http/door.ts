import { Limits, networkOf, siteOf } from '../security/limits';
import { DOOR, MOST_AT_ONCE, MOST_UPLOADS } from '../settings';

/** Turns away floods before anything is read or looked up. */
export class Door {
  /** Its own, so that a flood here can't make the limits for single actions start over. */
  readonly #limits = new Limits();
  readonly #uploads = new Map<string, number>();
  #inside = 0;

  constructor(readonly report: (trouble: string) => void) {}

  /** The larger network first, so that one attacker can't fill the memory with small ones. */
  isTooMuch(ip: string): boolean {
    const site = siteOf(ip);
    const network = networkOf(ip);
    return DOOR.some(
      ({ most, seconds }) =>
        (site !== undefined && !this.#limits.allows(`site:${site}`, most * 10, seconds)) ||
        !this.#limits.allows(network, most, seconds),
    );
  }

  /**
   * Counts the bodies that one network is still sending, because half a request costs an attacker nothing. Returns
   * false if there are too many. Otherwise the caller has to say when it is done.
   */
  beginUpload(ip: string): boolean {
    const [site, network] = [siteOf(ip), networkOf(ip)];
    const isFull = this.#uploadsOf(network) >= MOST_UPLOADS || this.#uploadsOf(site) >= MOST_UPLOADS * 10;
    if (!isFull) this.#countUploads(1, network, site);
    return !isFull;
  }

  endUpload(ip: string): void {
    this.#countUploads(-1, networkOf(ip), siteOf(ip));
  }

  /** Returns false if too many are waiting already. Otherwise the caller has to say when they leave. */
  enter(): boolean {
    if (this.#inside >= MOST_AT_ONCE) {
      this.report('too busy, some players were turned away');
      return false;
    }
    this.#inside += 1;
    return true;
  }

  leave(): void {
    this.#inside -= 1;
  }

  readonly #uploadsOf = (key = ''): number => this.#uploads.get(key) ?? 0;

  #countUploads(change: 1 | -1, ...keys: (string | undefined)[]): void {
    for (const key of keys) {
      if (key === undefined) continue;
      const count = this.#uploadsOf(key) + change;
      if (count === 0) this.#uploads.delete(key);
      else this.#uploads.set(key, count);
    }
  }
}
