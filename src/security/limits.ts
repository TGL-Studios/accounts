import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import { Window } from './window';

const MINUTE = 60;

/** Kept in memory only. No address ever reaches the database or the logs. */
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

/** The whole IPv4 address, or the /64 of an IPv6 one, which is what one household or phone gets. */
export const networkOf = (ip: string): string => (ip.includes(':') ? groupsOf(ip).slice(0, 4).join(':') : ip);

/** The /48 of an IPv6 address. One customer can own all of it, and with it 65,536 of the networks above. */
export const siteOf = (ip: string): string | undefined =>
  ip.includes(':') ? groupsOf(ip).slice(0, 3).join(':') : undefined;

export function limitBy({ limits }: Visit['env'], key: string, most: number, seconds?: number): void {
  if (!limits.allows(key, most, seconds)) throw new Refusal('too-many', 429);
}

const addressOf = ({ request }: Visit): string => request.headers.get('cf-connecting-ip') ?? 'unknown';

export function limitByNetwork(visit: Visit, action: string, most: number, seconds?: number): void {
  limitBy(visit.env, `${action}:${networkOf(addressOf(visit))}`, most, seconds);
}

/** Only for IPv6, where one attacker can have thousands of networks. */
export function limitBySite(visit: Visit, action: string, most: number, seconds?: number): void {
  const site = siteOf(addressOf(visit));
  if (site !== undefined) limitBy(visit.env, `${action}:site:${site}`, most, seconds);
}
