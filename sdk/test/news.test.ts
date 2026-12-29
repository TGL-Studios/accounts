import { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test } from 'vitest';
import type { Change, News } from '../src/contract.ts';
import { newsFrom } from '../src/server/answers.ts';
import { Players } from '../src/server/players.ts';

const ada = { account: 'ada', at: 1000 };
const news = (feed: string, last: number, changes: Change[] = []): News => ({
  feed,
  reset: false,
  last,
  more: false,
  changes,
});

let players: Players;
let token: string | undefined;
const isBanned = (): boolean => players.session(token)?.ban !== undefined;

beforeEach(async () => {
  const nothing = (): void => undefined;
  const game = { merge: nothing, remove: nothing, disconnect: nothing };
  players = new Players(new DatabaseSync(':memory:'), game, nothing);
  const welcome = { account: { id: 'ada', username: 'Ada' }, at: 1000, logins: [], news: news('a', 5) };
  token = await players.signIn(() => Promise.resolve(welcome), undefined);
});

test('applies each change once, also when two answers overlap', () => {
  const ban: Change = { ...ada, seq: 6, kind: 'banned', until: null, reason: null };
  players.apply({ feed: 'a', after: 5 }, news('a', 7, [ban, { ...ada, seq: 7, kind: 'unbanned' }]));
  expect(isBanned()).toBe(false);
  players.apply({ feed: 'a', after: 5 }, news('a', 6, [ban]));
  expect(isBanned()).toBe(false);
  expect(players.position).toEqual({ feed: 'a', after: 7 });
});

test('ignores answers to questions that no longer fit', () => {
  const ban: Change = { ...ada, seq: 50, kind: 'banned', until: null, reason: null };
  players.apply({ feed: 'a', after: 5 }, { ...news('b', 0), reset: true });
  expect(players.position).toEqual({ feed: 'b', after: 0 });
  players.apply({ feed: 'a', after: 5 }, news('a', 50, [ban]));
  players.apply({ feed: 'b', after: 49 }, news('b', 50, [ban]));
  players.apply({ feed: 'a', after: 5 }, { ...news('c', 0), reset: true });
  expect(players.position).toEqual({ feed: 'b', after: 0 });
  expect(isBanned()).toBe(false);
});

test('ends only the sessions that began before "sign out everywhere"', () => {
  const signedOut = (seq: number, before: number): News =>
    news('a', seq, [{ ...ada, seq, kind: 'signed_out', before }]);
  players.apply(players.position, signedOut(6, 999));
  expect(players.session(token)).toBeDefined();
  players.apply(players.position, signedOut(7, 1000));
  expect(players.session(token)).toBeUndefined();
});

test('skips what a later sign-in has made up for', () => {
  const ban: Change = { ...ada, at: 900, seq: 6, kind: 'banned', until: null, reason: null };
  players.apply(players.position, news('a', 6, [ban]));
  expect(isBanned()).toBe(false);
});

test('ignores kinds that it does not know, and refuses what is no news', () => {
  const answer = { ...news('a', 6), changes: [{ ...ada, seq: 6, kind: 'knighted' }] };
  expect(newsFrom(answer)).toEqual(news('a', 6));
  for (const bad of [null, [], {}, { ...answer, last: -1 }, { ...answer, changes: [{ kind: 'banned' }] }]) {
    expect(() => newsFrom(bad)).toThrow(/./u);
  }
});
