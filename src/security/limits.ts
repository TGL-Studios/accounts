import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { Window } from './window';

const MINUTE = 60;

export class Limits {
  readonly #windows = new Map<number, Window>();

  allows(key: string, most: number, seconds = MINUTE): boolean {
    let window = this.#windows.get(seconds);
    if (window === undefined) {
      window = new Window(seconds);
      this.#windows.set(seconds, window);
    }
    return window.count(key) <= most;
  }
}

function groupsOf(ip: string): string[] {
  const [head = '', tail] = ip.toLowerCase().split('::');
  const left = head.split(':').filter(Boolean);
  const right = (tail ?? '').split(':').filter(Boolean);
  const skipped = tail === undefined ? 0 : 8 - left.length - right.length;
  const zeros = Array.from({ length: Math.max(0, skipped) }, () => '0');
  return [...left, ...zeros, ...right].map((group) => group.replace(/^0+(?=.)/u, ''));
}

export const networkOf = (ip: string): string => (ip.includes(':') ? groupsOf(ip).slice(0, 4).join(':') : ip);

// One customer can own a whole /48, which holds 65,536 of the networks above.
export const siteOf = (ip: string): string | undefined =>
  ip.includes(':') ? groupsOf(ip).slice(0, 3).join(':') : undefined;

export function limitBy({ limits }: Visit['env'], key: string, most: number, seconds?: number): void {
  if (!limits.allows(key, most, seconds)) throw new Refusal('too-many', 429);
}

export function limitByNetwork(visit: Visit, action: string, most: number, seconds?: number): void {
  limitBy(visit.env, `${action}:${networkOf(visit.ip)}`, most, seconds);
}

export function limitBySite(visit: Visit, action: string, most: number, seconds?: number): void {
  const site = siteOf(visit.ip);
  if (site !== undefined) limitBy(visit.env, `${action}:site:${site}`, most, seconds);
}
