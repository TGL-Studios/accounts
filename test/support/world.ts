import { vi } from 'vitest';
import { FakeProviders } from '../../stand-in/providers';
import { ORIGIN } from './environment';

export class World extends FakeProviders {
  constructor() {
    super(new URL(ORIGIN).hostname);
    vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) =>
      this.answer(new Request(input, init)),
    );
  }
}
