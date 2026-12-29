import type { Change, Login, News, Welcome } from '../contract.ts';

/** The service answered with something that isn't part of the contract. */
class BadAnswer extends Error {}

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function objectFrom(value: unknown): Fields {
  if (!isObject(value)) throw new BadAnswer('an object is missing');
  return value;
}

function textFrom(fields: Fields, name: string): string {
  const value = fields[name];
  if (typeof value !== 'string' || value === '') throw new BadAnswer(`${name} is not a text`);
  return value;
}

function numberFrom(fields: Fields, name: string): number {
  const value = fields[name];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new BadAnswer(`${name} is not a whole number`);
  }
  return value;
}

function flagFrom(fields: Fields, name: string): boolean {
  const value = fields[name];
  if (typeof value !== 'boolean') throw new BadAnswer(`${name} is neither true nor false`);
  return value;
}

function listFrom(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new BadAnswer('a list is missing');
  return value;
}

/** Undefined for a kind that a newer service sends and this version doesn't know. */
function changeFrom(value: unknown): Change | undefined {
  const fields = objectFrom(value);
  const change = {
    seq: numberFrom(fields, 'seq'),
    account: textFrom(fields, 'account'),
    at: numberFrom(fields, 'at'),
  };
  switch (fields['kind']) {
    case 'renamed':
      return { ...change, kind: 'renamed', username: textFrom(fields, 'username') };
    case 'signed_out':
      return { ...change, kind: 'signed_out', before: numberFrom(fields, 'before') };
    case 'banned':
      return {
        ...change,
        kind: 'banned',
        until: fields['until'] === null ? null : numberFrom(fields, 'until'),
        reason: fields['reason'] === null ? null : textFrom(fields, 'reason'),
      };
    case 'merged': {
      const name = fields['username'] === undefined ? {} : { username: textFrom(fields, 'username') };
      return { ...change, kind: 'merged', into: textFrom(fields, 'into'), ...name };
    }
    case 'unbanned':
      return { ...change, kind: 'unbanned' };
    case 'deleted':
      return { ...change, kind: 'deleted' };
    default:
      return undefined;
  }
}

export function newsFrom(value: unknown): News {
  const fields = objectFrom(value);
  return {
    feed: textFrom(fields, 'feed'),
    reset: flagFrom(fields, 'reset'),
    last: numberFrom(fields, 'last'),
    more: flagFrom(fields, 'more'),
    changes: listFrom(fields['changes'])
      .map((change) => changeFrom(change))
      .filter((change) => change !== undefined),
  };
}

function loginFrom(value: unknown): Login {
  const fields = objectFrom(value);
  return { provider: textFrom(fields, 'provider'), id: textFrom(fields, 'id') };
}

export function welcomeFrom(value: unknown): Required<Welcome> {
  const fields = objectFrom(value);
  const account = objectFrom(fields['account']);
  return {
    account: { id: textFrom(account, 'id'), username: textFrom(account, 'username') },
    at: numberFrom(fields, 'at'),
    logins: listFrom(fields['logins'] ?? []).map((login) => loginFrom(login)),
    news: newsFrom(fields['news']),
  };
}
