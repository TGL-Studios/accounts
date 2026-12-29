import { hasGoodForm, isBadUsername, usernameKey } from '../src/accounts/usernames';
import { DAY, FOREVER, now } from '../src/settings';
import type { Database } from '../src/database';
import { Mistake } from './mistake';
import {
  ban,
  blockName,
  describe,
  forceName,
  freeName,
  lookUp,
  unban,
  type Account,
  type NameState,
} from './actions';

export const USAGE = `Commands:

  find <name>
  ban <name> [--days 30] [--reason "Cheating"]     without --days, for good
  unban <name>
  rename <name> <new name> [--block-old]
  block-name <name>
  free-name <name>`;

export type Options = { days?: string; reason?: string; 'block-old'?: boolean };
/** What a command found, and what it would do after a yes. */
export type Plan = { says: string; run?: () => void };

type Command = (db: Database, names: readonly string[], options: Options) => Plan;

const COMMANDS: ReadonlyMap<string, Command> = new Map<string, Command>([
  ['find', find],
  ['ban', planBan],
  ['unban', planUnban],
  ['rename', planRename],
  ['block-name', planBlock],
  ['free-name', planFree],
]);

export function makePlan(db: Database, words: readonly string[], options: Options): Plan {
  const [command = '', ...names] = words;
  const plan = COMMANDS.get(command);
  if (plan === undefined || names.length !== (command === 'rename' ? 2 : 1)) throw new Mistake(USAGE);
  return plan(db, names, options);
}

const dateOf = (seconds: number): string =>
  `${new Date(seconds * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const endOf = (until: number): string => (until === FOREVER ? 'for good' : `until ${dateOf(until)}`);
const isBanned = ({ banUntil: until }: Account): boolean => until !== null && until > now();

function sayState(name: string, found: Exclude<NameState, { state: 'used' }>): string {
  if (found.state === 'held')
    return `Nobody is called ${name}. It is an old name, held until ${dateOf(found.until)}.`;
  return found.state === 'blocked' ? `${name} is blocked.` : `Nobody is called ${name}.`;
}

function requireAccount(db: Database, name = ''): Account {
  const found = lookUp(db, name);
  if (found.state !== 'used') throw new Mistake(sayState(name, found));
  return found.account;
}

function find(db: Database, [name = '']: readonly string[]): Plan {
  const found = lookUp(db, name);
  if (found.state !== 'used') return { says: sayState(name, found) };
  const { account } = found;
  const { providers, passkeys, sessions, games } = describe(db, account.id);
  const lines = [
    `${account.username} (${account.id})`,
    `Made ${dateOf(account.made)}`,
    `Signs in with ${providers.join(', ')}${passkeys > 0 ? `, and ${passkeys} passkey(s)` : ''}`,
    `Signed in on ${sessions} device(s)`,
    `Games: ${games.join(', ') || 'none'}`,
  ];
  if (isBanned(account))
    lines.push(`Banned ${endOf(account.banUntil ?? FOREVER)}. Reason: ${account.banReason ?? 'none given'}`);
  if (account.deleteAt !== null) lines.push(`Will be deleted on ${dateOf(account.deleteAt)}`);
  return { says: lines.join('\n') };
}

function planBan(db: Database, [name]: readonly string[], { days, reason }: Options): Plan {
  if (days !== undefined && !/^[1-9]\d{0,3}$/u.test(days))
    throw new Mistake('--days needs a whole number from 1 to 9999.');
  const { id, username } = requireAccount(db, name);
  const until = days === undefined ? null : now() + Number(days) * DAY;
  // Whatever shows the reason ends the sentence itself.
  const shown = reason?.trim().replace(/\.$/u, '') ?? null;
  return {
    says: `Ban ${username} from all games ${endOf(until ?? FOREVER)}. The player sees this reason: ${shown ?? 'none'}`,
    run: (): void => {
      ban(db, id, until, shown);
    },
  };
}

function planUnban(db: Database, [name]: readonly string[]): Plan {
  const account = requireAccount(db, name);
  if (!isBanned(account)) return { says: `${account.username} isn't banned.` };
  return {
    says: `End the ban of ${account.username}.`,
    run: (): void => {
      unban(db, account.id);
    },
  };
}

function planRename(
  db: Database,
  [name, newName = '']: readonly string[],
  { 'block-old': blocksOld = false }: Options,
): Plan {
  if (!hasGoodForm(newName)) throw new Mistake(`${newName} doesn't follow the rules for usernames.`);
  const account = requireAccount(db, name);
  const found = lookUp(db, newName);
  const isOwn =
    (found.state === 'used' && found.account.id === account.id) ||
    (found.state === 'held' && found.by === account.id);
  if (newName === account.username) throw new Mistake(`${newName} is the name already.`);
  if (found.state === 'used' && !isOwn) throw new Mistake(`${newName} is taken.`);
  if (found.state !== 'used' && found.state !== 'free' && !isOwn)
    throw new Mistake(`${sayState(newName, found)} Use free-name first.`);

  const lines = [`Rename ${account.username} to ${newName}.`];
  if (usernameKey(newName) !== usernameKey(account.username))
    lines.push(blocksOld ? 'Block the old name for good.' : 'Hold the old name for 90 days.');
  if (isBadUsername(newName)) lines.push(`Players can't pick ${newName} themselves.`);
  return {
    says: lines.join('\n'),
    run: (): void => {
      forceName(db, account, newName, blocksOld);
    },
  };
}

function planBlock(db: Database, [name = '']: readonly string[]): Plan {
  if (!hasGoodForm(name))
    throw new Mistake(`${name} doesn't follow the rules, so nobody can have it anyway.`);
  const found = lookUp(db, name);
  if (found.state === 'used') throw new Mistake(`${name} is in use. Rename that player with --block-old.`);
  if (found.state === 'blocked') return { says: sayState(name, found) };
  return {
    says: `Block ${name} for good.`,
    run: (): void => {
      blockName(db, name);
    },
  };
}

function planFree(db: Database, [name = '']: readonly string[]): Plan {
  const found = lookUp(db, name);
  if (found.state === 'used') throw new Mistake(`${name} is in use.`);
  if (found.state === 'free') return { says: sayState(name, found) };
  return {
    says: `${sayState(name, found)} Let anybody have it.`,
    run: (): void => {
      freeName(db, name);
    },
  };
}
