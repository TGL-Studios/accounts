import { type GameCallbacks, type Log, requireDone } from './game.ts';
import type { Tables } from './tables.ts';

type Move = { id: number; account: string; into: string | null };

/**
 * Merges and deletions that the game's own data still has to follow. Each is noted together with the change that caused
 * it, and crossed out together with the game's work, so a crash can't lose one or do it twice.
 */
export class Moves {
  readonly #tables: Tables;
  readonly #game: GameCallbacks;
  readonly #log: Log;

  constructor(tables: Tables, game: GameCallbacks, log: Log) {
    this.#tables = tables;
    this.#game = game;
    this.#log = log;
  }

  add(account: string, into: string | null): void {
    this.#tables.run('INSERT INTO tgl_moves (account, into_account) VALUES (:account, :into)', {
      account,
      into,
    });
  }

  run(): void {
    const moves = this.#tables.all<Move>(
      'SELECT id, account, into_account AS "into" FROM tgl_moves ORDER BY id',
    );
    const stuck = new Set<string | null>();
    for (const move of moves) {
      // A into B and then B into C only works in that order.
      const isStuck = stuck.has(move.account) || (move.into !== null && stuck.has(move.into));
      if (isStuck || !this.#isDone(move)) stuck.add(move.account).add(move.into);
    }
  }

  #isDone({ id, account, into }: Move): boolean {
    try {
      this.#tables.transaction(() => {
        if (into === null) requireDone(this.#game.remove(account), 'remove');
        else requireDone(this.#game.merge(account, into), 'merge');
        this.#tables.run('DELETE FROM tgl_moves WHERE id = :id', { id });
      });
      return true;
    } catch (error) {
      this.#log(`${into === null ? 'remove' : 'merge'} failed and will run again`, error);
      return false;
    }
  }
}
