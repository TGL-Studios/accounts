import { Refusal } from '../http/refusal';
import type { Visit } from '../http/visit';
import type { Sealed } from '../security/sealing';

type PasskeyFlow = Extract<Sealed['flow'], { provider: 'passkey' }>;

export const LONGEST = { id: 1400, data: 4000 } as const;

export async function takeFlow(visit: Visit): Promise<PasskeyFlow> {
  const flow = await visit.unseal('flow');
  visit.cookies.drop('flow');
  if (flow?.provider !== 'passkey') throw new Refusal('old');
  return flow;
}
