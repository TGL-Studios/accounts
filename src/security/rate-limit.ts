import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';

/** The whole IPv4 address, or the /64 of an IPv6 one, which is what one household or phone gets. */
export function networkOf(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [head = '', tail] = ip.toLowerCase().split('::');
  const left = head.split(':').filter(Boolean);
  const right = (tail ?? '').split(':').filter(Boolean);
  const skipped = tail === undefined ? 0 : 8 - left.length - right.length;
  const groups = [...left, ...Array.from({ length: Math.max(0, skipped) }, () => '0'), ...right];
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/u, ''))
    .join(':');
}

export async function limitBy(binding: RateLimit, key: string): Promise<void> {
  // A broken counter must not lock everybody out.
  const { success } = await binding.limit({ key }).catch(() => ({ success: true }));
  if (!success) throw new Refusal('too-many', 429);
}

/** The address is only a key in Cloudflare's counter. It never reaches the database or the logs. */
export const limitByNetwork = (visit: Visit, binding: RateLimit, action: string): Promise<void> =>
  limitBy(binding, `${action}:${networkOf(visit.request.headers.get('cf-connecting-ip') ?? 'unknown')}`);
