import type { Visit } from '../http/visit';
import { limitByNetwork } from '../security/rate-limit';

/** For the outside monitor. */
export async function health(visit: Visit): Promise<Response> {
  await limitByNetwork(visit, visit.env.LIMIT_60, 'health');
  await visit.env.DB.prepare('SELECT 1').run();
  return visit.json({ ok: true });
}
