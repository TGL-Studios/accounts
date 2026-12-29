import type { Server } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { expect, type Page, test } from '@playwright/test';
import { Accounts } from '../../src/server/index.ts';
import { StandIn } from '../../src/stand-in/index.ts';
import type { View } from '../../src/view.ts';
import { closeSite, openSite } from './site.ts';

let server: Server;
let origin: string;
let service: StandIn;
let accounts: Accounts;
let isAway = false;

const nothing = (): void => undefined;

test.beforeEach(async () => {
  const port = 3220 + test.info().parallelIndex;
  origin = `http://localhost:${String(port)}`;
  isAway = false;
  service = await StandIn.open({
    clients: [{ id: 'game', secrets: ['secret'], returnAddress: `${origin}/account/back` }],
  });
  accounts = new Accounts({
    client: { id: 'game', secret: 'secret' },
    origin,
    returnPath: '/account/back',
    service: service.origin,
    database: new DatabaseSync(':memory:'),
    game: { merge: nothing, remove: nothing, disconnect: nothing },
    log: nothing,
  });
  server = await openSite(port, (request, response) => {
    if (isAway) request.socket.destroy();
    else void accounts.answer(request, response);
  });
});

test.afterEach(async () => {
  accounts.close();
  closeSite(server);
  await service.close();
});

const refresh = (page: Page): Promise<void> => page.evaluate(() => globalThis.seen.account.refresh());
const viewOf = (page: Page): Promise<View | undefined> =>
  page.evaluate(async () => {
    await globalThis.seen.account.ready;
    return globalThis.seen.account.view;
  });

async function signIn(page: Page, username: string): Promise<void> {
  await page.evaluate(() => globalThis.seen.account.signIn());
  await page.getByLabel('Username').fill(username);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(`${origin}/**`);
}

test('signs in on the stand-in and comes back to the same place', async ({ page }) => {
  await page.goto(`${origin}/join?beta&x=a+b#code%201`);
  expect(await viewOf(page)).toMatchObject({ state: 'signed-out' });
  await signIn(page, 'Ada');
  expect(await viewOf(page)).toMatchObject({ state: 'signed-in', username: 'Ada' });
  expect(await page.evaluate(() => globalThis.seen.account.outcome)).toBe('in');
  await expect(page).toHaveURL(`${origin}/join?beta&x=a+b#code%201`);
  await page.reload();
  expect(await viewOf(page)).toMatchObject({ state: 'signed-in' });
  expect(await page.evaluate(() => globalThis.seen.account.outcome)).toBeUndefined();
});

test('knows when the player cancelled, and believes no other word in the address', async ({ page }) => {
  await page.goto(origin);
  await page.evaluate(() => globalThis.seen.account.signIn('/city'));
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.waitForURL(`${origin}/city`);
  expect(await page.evaluate(() => globalThis.seen.account.outcome)).toBe('cancelled');
  await page.goto(`${origin}//x?signed=constructor&a=1`);
  expect(await page.evaluate(() => globalThis.seen.account.outcome)).toBeUndefined();
  await expect(page).toHaveURL(`${origin}//x?a=1`);
});

test('nobody is signed out while the game cannot be reached', async ({ page }) => {
  await page.goto(origin);
  await signIn(page, 'Ada');
  await viewOf(page);
  isAway = true;
  await refresh(page);
  expect(await viewOf(page)).toMatchObject({ state: 'signed-in' });
  expect(await page.evaluate(() => globalThis.seen.account.signOut())).toBe(false);
  expect(await viewOf(page)).toMatchObject({ state: 'signed-in' });
  isAway = false;
  expect(await page.evaluate(() => globalThis.seen.account.signOut())).toBe(true);
  expect(await viewOf(page)).toMatchObject({ state: 'signed-out' });
});

test("reports a mistake in the game's own address", async ({ page }) => {
  const mistake = page.waitForEvent('pageerror');
  await page.goto(`${origin}/#lost`);
  expect((await mistake).message).toBe('the game has no address');
});

test('tells the game when someone else has signed in in another tab', async ({ page, context }) => {
  await page.goto(origin);
  await signIn(page, 'Ada');
  await viewOf(page);
  const other = await context.newPage();
  await other.goto(origin);
  await signIn(other, 'Bea');
  await refresh(page);
  expect(await page.evaluate(() => globalThis.seen.events.at(-1))).toBe('signed-in > signed-in');
  expect(await viewOf(page)).toMatchObject({ id: service.idOf('Bea') });
});
