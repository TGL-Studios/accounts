import type { Login } from '../contract.ts';
import type { Player } from '../view.ts';

// oxlint-disable-next-line typescript/no-invalid-void-type
export type Done = void | undefined;

export type GameCallbacks = {
  arrive?: (player: Player, logins: readonly Login[]) => Done;
  merge: (from: string, into: string) => Done;
  remove: (id: string) => Done;
  disconnect: (id: string) => Done;
};

export type Log = (what: string, error: unknown) => void;

export function requireDone(returned: unknown, name: string): void {
  if (!(returned instanceof Promise)) return;
  // Or its own failure would end the whole process.
  returned.catch(() => {});
  throw new TypeError(`${name} must not be async, because its work has to be done when it returns`);
}
