import type { View } from '../view.ts';

type Fields = Partial<Record<'canSignIn' | 'state' | 'id' | 'username' | 'until' | 'reason', unknown>>;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null;

export function readView(value: unknown): View | undefined {
  if (!isObject(value)) return undefined;
  const { canSignIn, id, reason, state, until, username } = value;
  if (typeof canSignIn !== 'boolean') return undefined;
  if (state === 'signed-out') return { canSignIn, state };
  if (typeof username !== 'string') return undefined;
  if (state === 'signed-in' && typeof id === 'string') return { canSignIn, state, id, username };
  const isUntil = until === null || typeof until === 'number';
  const isReason = reason === null || typeof reason === 'string';
  if (state !== 'banned' || !isUntil || !isReason) return undefined;
  return { canSignIn, state, username, until, reason };
}
