import type { Visit } from '../http/visit';
import { limitByNetwork } from '../security/limits';

export function health(visit: Visit): Response {
  limitByNetwork(visit, 'health', 60);
  visit.env.db.get('SELECT 1 FROM accounts LIMIT 1');
  return visit.json({ ok: true });
}
