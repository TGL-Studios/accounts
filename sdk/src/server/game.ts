import type { Login } from '../contract.ts';
import type { Player } from '../view.ts';

/** For functions that must be done when they return. An async function doesn't fit this type, unlike plain void. */
// oxlint-disable-next-line typescript/no-invalid-void-type
export type Done = void | undefined;

/**
 * What the game does itself. `arrive`, `merge`, and `remove` run inside a transaction on the game's database, together
 * with our own changes: either all of it happens or nothing. So they must not begin one themselves.
 */
export type GameCallbacks = {
  /** Someone has signed in, for the first time or again. `logins` are only filled for a game that moves old players over. */
  arrive?: (player: Player, logins: readonly Login[]) => Done;
  /** Two accounts became one. Everything of `from` now belongs to `into`, who may already have something here. */
  merge: (from: string, into: string) => Done;
  /** The account is gone, and so must be everything the game keeps about it. */
  remove: (id: string) => Done;
  /** Close every open connection of this player. A ban does nothing to a connection that is already open. */
  disconnect: (id: string) => Done;
};

export type Log = (what: string, error: unknown) => void;

/** TypeScript already refuses async callbacks, but a game in JavaScript wouldn't notice that its work isn't safe. */
export function requireDone(returned: unknown, name: string): void {
  if (!(returned instanceof Promise)) return;
  // Its own failure would otherwise end the whole process.
  returned.catch(() => {});
  throw new TypeError(`${name} must not be async, because its work has to be done when it returns`);
}
