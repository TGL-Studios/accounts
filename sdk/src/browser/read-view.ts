import type { View } from '../view.ts';

type Fields = Partial<Record<'canSignIn' | 'state' | 'id' | 'username' | 'until' | 'reason', unknown>>;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null;

/** Undefined for anything else, like the page that a proxy sends while the game's server restarts. */
export function readView(value: unknown): View | undefined {
  if (!isObject(value)) return undefined;
  const { canSignIn, id, reason, state, until, username } = value;
  if (typeof canSignIn !== 'boolean') return undefined;
  if (state === 'signed-out') return { canSignIn, state };
  if (typeof username !== 'string') return undefined;
  if (state === 'signed-in' && typeof id === 'string') return { canSignIn, state, id, username };
  if (state !== 'banned') return undefined;
  return {
    canSignIn,
    state,
    username,
    until: typeof until === 'number' ? until : null,
    reason: typeof reason === 'string' ? reason : null,
  };
}
