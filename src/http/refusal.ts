import type { ProviderName, Reason } from '../../shared/answers';

export class Refusal extends Error {
  override readonly name = 'Refusal';

  constructor(
    readonly reason: Reason,
    readonly status = 400,
    readonly details: Readonly<Record<string, string | number>> = {},
  ) {
    super(reason);
  }
}

export const providerRefusal = (provider: ProviderName): Refusal =>
  new Refusal('provider', 502, { provider });
