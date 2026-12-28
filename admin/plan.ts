import { hasGoodForm, isBadUsername, usernameKey } from '../src/accounts/usernames';
import { DAY, FOREVER, now } from '../src/settings';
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

export const USAGE = `npm run admin -- <command> [--test | --local]

  find <name>
  ban <name> [--days 30] [--reason "Cheating"]     without --days, for good
  unban <name>
  rename <name> <new name> [--block-old]
  block-name <name>
  free-name <name>

Without --test or --local, this changes the real accounts.`;

export type Options = { days?: string; reason?: string; 'block-old'?: boolean };
/** What a command found, and what it would do after a yes. */
export type Plan = { says: string; run?: () => Promise<unknown> };

/** For mistakes in what was typed. */
export class Mistake extends Error {}

type Command = (db: D1Database, names: readonly string[], options: Options) => Promise<Plan>;

const COMMANDS: ReadonlyMap<string, Command> = new Map<string, Command>([
  ['find', find],
  ['ban', planBan],
  ['unban', planUnban],
  ['rename', planRename],
  ['block-name', planBlock],
  ['free-name', planFree],
]);

export function makePlan(db: D1Database, words: readonly string[], options: Options): Promise<Plan> {
  const [command = '', ...names] = words;
  const plan = COMMANDS.get(command);
  if (plan === undefined || names.length !== (command === 'rename' ? 2 : 1)) throw new Mistake(USAGE);
  return plan(db, names, options);
}

const dateOf = (seconds: number): string =>
  `${new Date(seconds * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const endOf = (until: number): string => (until === FOREVER ? 'for good' : `until ${dateOf(until)}`);
const isBanned = ({ ban_until: until }: Account): boolean => until !== null && until > now();

function sayState(name: string, found: Exclude<NameState, { state: 'used' }>): string {
  if (found.state === 'held')
    return `Nobody is called ${name}. It is an old name, held until ${dateOf(found.until)}.`;
  return found.state === 'blocked' ? `${name} is blocked.` : `Nobody is called ${name}.`;
}

async function requireAccount(db: D1Database, name = ''): Promise<Account> {
  const found = await lookUp(db, name);
  if (found.state !== 'used') throw new Mistake(sayState(name, found));
  return found.account;
}

async function find(db: D1Database, [name = '']: readonly string[]): Promise<Plan> {
  const found = await lookUp(db, name);
  if (found.state !== 'used') return { says: sayState(name, found) };
  const { account } = found;
  const { providers, passkeys, sessions, games } = await describe(db, account.id);
  const lines = [
    `${account.username} (${account.id})`,
    `Made ${dateOf(account.made)}`,
    `Signs in with ${providers.join(', ')}${passkeys > 0 ? `, and ${passkeys} passkey(s)` : ''}`,
    `Signed in on ${sessions} device(s)`,
    `Games: ${games.join(', ') || 'none'}`,
  ];
  if (isBanned(account))
    lines.push(
      `Banned ${endOf(account.ban_until ?? FOREVER)}. Reason: ${account.ban_reason ?? 'none given'}`,
    );
  if (account.delete_at !== null) lines.push(`Will be deleted on ${dateOf(account.delete_at)}`);
  return { says: lines.join('\n') };
}

async function planBan(db: D1Database, [name]: readonly string[], { days, reason }: Options): Promise<Plan> {
  if (days !== undefined && !/^[1-9]\d{0,3}$/u.test(days))
    throw new Mistake('--days needs a whole number from 1 to 9999.');
  const { id, username } = await requireAccount(db, name);
  const until = days === undefined ? null : now() + Number(days) * DAY;
  return {
    says: `Ban ${username} from all games ${endOf(until ?? FOREVER)}. The player sees this reason: ${reason ?? 'none'}`,
    run: () => ban(db, id, until, reason ?? null),
  };
}

async function planUnban(db: D1Database, [name]: readonly string[]): Promise<Plan> {
  const account = await requireAccount(db, name);
  if (!isBanned(account)) return { says: `${account.username} isn't banned.` };
  return { says: `End the ban of ${account.username}.`, run: () => unban(db, account.id) };
}

async function planRename(
  db: D1Database,
  [name, newName = '']: readonly string[],
  { 'block-old': blocksOld = false }: Options,
): Promise<Plan> {
  if (!hasGoodForm(newName)) throw new Mistake(`${newName} doesn't follow the rules for usernames.`);
  const account = await requireAccount(db, name);
  const found = await lookUp(db, newName);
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
  return { says: lines.join('\n'), run: () => forceName(db, account, newName, blocksOld) };
}

async function planBlock(db: D1Database, [name = '']: readonly string[]): Promise<Plan> {
  if (!hasGoodForm(name))
    throw new Mistake(`${name} doesn't follow the rules, so nobody can have it anyway.`);
  const found = await lookUp(db, name);
  if (found.state === 'used') throw new Mistake(`${name} is in use. Rename that player with --block-old.`);
  if (found.state === 'blocked') return { says: sayState(name, found) };
  return { says: `Block ${name} for good.`, run: () => blockName(db, name) };
}

async function planFree(db: D1Database, [name = '']: readonly string[]): Promise<Plan> {
  const found = await lookUp(db, name);
  if (found.state === 'used') throw new Mistake(`${name} is in use.`);
  if (found.state === 'free') return { says: sayState(name, found) };
  return { says: `${sayState(name, found)} Let anybody have it.`, run: () => freeName(db, name) };
}
