import { Limits, networkOf, siteOf } from '../security/limits';
import { DOOR, MOST_UPLOADS, MOST_WAITING } from '../settings';

type Group = { key: string; share: number };

const SITE_SHARE = 10;

function groupsOf(ip: string): Group[] {
  const site = siteOf(ip);
  const network = { key: networkOf(ip), share: 1 };
  // The larger group first, or one attacker could fill the memory with small ones.
  return site === undefined ? [network] : [{ key: `site:${site}`, share: SITE_SHARE }, network];
}

export class Door {
  readonly #limits = new Limits();
  readonly #uploads = new Map<string, number>();
  #waiting = 0;

  constructor(readonly report: (trouble: string) => void) {}

  isTooMuch(ip: string): boolean {
    const groups = groupsOf(ip);
    return DOOR.some(({ most, seconds }) =>
      groups.some(({ key, share }) => !this.#limits.allows(key, most * share, seconds)),
    );
  }

  beginUpload(ip: string): boolean {
    const groups = groupsOf(ip);
    if (groups.some(({ key, share }) => this.#uploadsOf(key) >= MOST_UPLOADS * share)) return false;
    for (const { key } of groups) this.#uploads.set(key, this.#uploadsOf(key) + 1);
    return true;
  }

  endUpload(ip: string): void {
    for (const { key } of groupsOf(ip)) {
      const left = this.#uploadsOf(key) - 1;
      if (left === 0) this.#uploads.delete(key);
      else this.#uploads.set(key, left);
    }
  }

  enter(): boolean {
    if (this.#waiting >= MOST_WAITING) {
      this.report('too busy, some players were turned away');
      return false;
    }
    this.#waiting += 1;
    return true;
  }

  leave(): void {
    this.#waiting -= 1;
  }

  #uploadsOf(key: string): number {
    return this.#uploads.get(key) ?? 0;
  }
}
