import { expect, test } from 'vitest';
import { Browser } from './support/browser.ts';
import { type Game, startGame } from './support/game.ts';

const FAILED = '/?signed=failed';

/** Changes the link that leads back to the game. */
function change(link: string, values: Record<string, string>): string {
  const url = new URL(link);
  for (const [name, value] of Object.entries(values)) url.searchParams.set(name, value);
  return url.href;
}

async function expectRefused(game: Game, browser: Browser, link: string): Promise<void> {
  const before = game.exchanges();
  expect(await browser.next(link)).toBe(game.origin + FAILED);
  expect(game.exchanges()).toBe(before);
  expect(await game.view(browser)).toMatchObject({ state: 'signed-out' });
}

test('never asks the service about a code that is made up', async () => {
  const game = await startGame();
  game.service.username = 'Ada';
  const made = 'A'.repeat(43);
  const codes = ['', 'x', made, `${made}.`, `${made}.${made}`, `${made}.${made}.${made}`, `.${made}`, '..'];
  for (const code of codes) {
    const browser = new Browser();
    const link = await game.leave(browser);
    await expectRefused(game, browser, change(link, { code }));
  }
});

test('never asks the service about a code with another random part or for another state', async () => {
  const game = await startGame();
  game.service.username = 'Ada';
  const [one, two] = [new Browser(), new Browser()];
  const [first, second] = [await game.leave(one), await game.leave(two)];
  const codeOf = (link: string): string => new URL(link).searchParams.get('code') ?? '';
  const stateOf = (link: string): string => new URL(link).searchParams.get('state') ?? '';
  const [, seal = ''] = codeOf(first).split('.');
  await expectRefused(game, one.copy(), change(first, { code: codeOf(second) }));
  await expectRefused(game, one.copy(), change(first, { code: `${'B'.repeat(43)}.${seal}` }));
  await expectRefused(game, one.copy(), change(first, { state: stateOf(second) }));
  await expectRefused(game, one.copy(), second);
});

test('refuses an answer that names another service, or none', async () => {
  const game = await startGame();
  game.service.username = 'Ada';
  const browser = new Browser();
  const link = await game.leave(browser);
  await expectRefused(game, browser.copy(), change(link, { iss: 'https://evil.example' }));
  await expectRefused(game, browser.copy(), link.replace(/&iss=[^&]*/u, ''));
});

test('uses a link only once, also if the browser still has the cookie', async () => {
  const game = await startGame();
  game.service.username = 'Ada';
  const browser = new Browser();
  const link = await game.leave(browser);
  const thief = browser.copy();
  await browser.next(link);
  expect(game.exchanges()).toBe(1);
  await expectRefused(game, thief, link);
  // The honest player only went back in the browser's history.
  expect(await browser.next(link)).toBe(`${game.origin}/`);
  expect(await game.view(browser)).toMatchObject({ state: 'signed-in' });
});

test('asks the service once when the same link is opened twice at the same time', async () => {
  const game = await startGame();
  game.service.username = 'Ada';
  const browser = new Browser();
  const link = await game.leave(browser);
  const answers = await Promise.all([browser.copy().next(link), browser.copy().next(link)]);
  expect(answers.toSorted()).toEqual([`${game.origin}/?signed=failed`, `${game.origin}/?signed=in`]);
  expect(game.exchanges()).toBe(1);
});

test('nobody can sign another browser in to their own account', async () => {
  const game = await startGame();
  game.service.username = 'Mallory';
  const link = await game.leave(new Browser());
  await expectRefused(game, new Browser(), link);

  // The victim is just signing in as well, and still can.
  const victim = new Browser();
  game.service.username = 'Ada';
  const own = await game.leave(victim);
  await expectRefused(game, victim, link);
  await victim.next(own);
  expect(await game.view(victim)).toMatchObject({ username: 'Ada' });
});

test('refuses a cookie that was changed or belongs to something else', async () => {
  const game = await startGame();
  game.service.username = 'Ada';
  const browser = new Browser();
  const link = await game.leave(browser);
  const [[name = '', value = ''] = []] = browser.cookies;
  for (const cookie of [
    '',
    'x',
    value.slice(0, -4),
    `${value.startsWith('A') ? 'B' : 'A'}${value.slice(1)}`,
    `${value}AAAA`,
  ]) {
    const other = new Browser();
    other.cookies.set(name, cookie);
    await expectRefused(game, other, link);
  }
});

test('nobody else can sign a player out', async () => {
  const game = await startGame();
  const browser = await game.signIn('Ada');
  expect(await game.signOut(browser, 'https://evil.example')).toBe(403);
  expect(await game.signOut(browser, 'null')).toBe(403);
  const { status } = await browser.open(`${game.origin}/account/out`, { method: 'POST' });
  expect(status).toBe(403);
  expect(await game.view(browser)).toMatchObject({ state: 'signed-in' });
});

test('stays on the game when it sends a player on', async () => {
  const game = await startGame();
  game.service.username = 'Ada';
  const { origin } = game;
  const pages: Record<string, string> = {
    '//evil.example': `${origin}/?signed=in`,
    '/\\evil.example': `${origin}/?signed=in`,
    '/\t/evil.example': `${origin}/?signed=in`,
    'https://evil.example': `${origin}/?signed=in`,
    'javascript:alert(1)': `${origin}/?signed=in`,
    '/.//evil.example': `${origin}/?signed=in`,
    '/..//evil.example/': `${origin}/?signed=in`,
    '/a\r\nSet-Cookie: x=y': `${origin}/aSet-Cookie:%20x=y?signed=in`,
    '/account/in?to=/account/in': `${origin}/?signed=in`,
    '/account/back/tgl?code=x': `${origin}/?signed=in`,
    '/?signed=failed&a=1': `${origin}/?a=1&signed=in`,
    [`/${'a'.repeat(500)}`]: `${origin}/?signed=in`,
  };
  for (const [to, expected] of Object.entries(pages)) {
    const browser = new Browser();
    expect(await browser.next(await game.leave(browser, to)), to).toBe(expected);
  }
});

test('writes no secret into its log', async () => {
  const game = await startGame();
  game.service.username = 'Ada';
  const browser = new Browser();
  const links = [await game.leave(browser)];
  for (const trouble of [{ status: 401 }, { status: 500 }, 'cut off'] as const) {
    game.service.trouble = trouble;
    await browser.next(links.at(-1) ?? '');
    game.service.trouble = undefined;
    await game.readChanges();
    links.push(await game.leave(browser));
  }
  const lines = game.log.join('\n');
  expect(game.log.length).toBeGreaterThan(2);
  const parts = links
    .flatMap((link) => [...new URL(link).searchParams.values()])
    .filter((part) => part.length > 20);
  for (const secret of [
    'a-secret-that',
    ...browser.cookies.values(),
    ...parts.filter((part) => !part.startsWith('http')),
  ])
    expect(lines).not.toContain(secret);
});
