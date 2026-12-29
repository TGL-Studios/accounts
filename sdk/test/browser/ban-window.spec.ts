import type { Server } from 'node:http';
import { expect, type Locator, type Page, test } from '@playwright/test';
import type { View } from '../../src/view.ts';
import { closeSite, openSite } from './site.ts';

const PLAYING: View = { canSignIn: true, state: 'signed-in', id: 'a', username: 'Ada' };
const BANNED: View = {
  canSignIn: true,
  state: 'banned',
  username: 'Ada',
  until: Date.UTC(2027, 2, 3, 12) / 1000,
  reason: 'Cheating',
};
let server: Server;
let origin: string;
let view: View | undefined;
let asked: string[];

test.beforeAll(async () => {
  const port = 3210 + test.info().parallelIndex;
  origin = `http://localhost:${String(port)}`;
  server = await openSite(port, (request, response) => {
    asked.push(`${request.method ?? ''} ${request.url ?? ''}`);
    if (view === undefined) {
      response.writeHead(502).end('<h1>Bad gateway</h1>');
    } else if (request.url?.startsWith('/account/out') === true) {
      view = { canSignIn: true, state: 'signed-out' };
      response.writeHead(204).end();
    } else {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(view));
    }
  });
});

test.afterAll(() => {
  closeSite(server);
});

test.beforeEach(({ page }) => {
  asked = [];
  view = BANNED;
  // A broken rule for styles would only show up here.
  page.on('console', (message) => {
    if (message.type() === 'error') expect.soft(message.text()).not.toContain('Content Security Policy');
  });
});

const windowOf = (page: Page): Locator => page.getByRole('dialog');
const eventsOf = (page: Page): Promise<string[]> => page.evaluate(() => globalThis.seen.events);

test('says until when, why, and what to do', async ({ page }) => {
  await page.goto(origin);
  const dialog = windowOf(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleName("You're banned until March 3, 2027.");
  await expect(dialog.getByRole('paragraph').filter({ hasText: /./u })).toHaveText([
    'Reason: Cheating.',
    'To appeal, email support@tglstudios.com.',
  ]);
  expect(await dialog.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
    'rgb(32, 32, 30)',
  );
  expect(await dialog.evaluate((element) => getComputedStyle(element).fontFamily)).toContain('Verdana');
  expect(await eventsOf(page)).toEqual(['stop', 'nothing > banned']);
});

test('a ban for good has no date, and a reason can be missing', async ({ page }) => {
  view = { ...BANNED, until: null, reason: null };
  await page.goto(origin);
  await expect(windowOf(page)).toHaveAccessibleName("You're banned.");
  await expect(windowOf(page)).not.toContainText('Reason');
});

test('cannot be closed, and keeps keys and pointers from the game', async ({ page, isMobile }) => {
  await page.goto(origin);
  const dialog = windowOf(page);
  await expect(dialog).toBeVisible();
  for (const key of ['Escape', 'Escape', 'Escape', ' ', 'Enter', 'w']) await page.keyboard.press(key);
  await page.mouse.click(5, 5);
  if (!isMobile) await page.mouse.wheel(0, 200);
  await expect(dialog).toBeVisible();
  // Something in the page takes it away.
  await page.evaluate(() => document.querySelector('tgl-ban')?.shadowRoot?.querySelector('dialog')?.close());
  await expect(dialog).toBeVisible();
  await page.evaluate(() => document.querySelector('tgl-ban')?.remove());
  await page.evaluate(() => globalThis.seen.account.refresh());
  await expect(dialog).toBeVisible();
  await page.mouse.click(5, 5);
  expect(await dialog.evaluate((element) => element.matches(':modal'))).toBe(true);
  expect(await page.evaluate(() => globalThis.seen.heard)).toEqual([]);
  expect(asked.filter((request) => request.startsWith('POST'))).toEqual([]);
});

test('has the focus on the window, and the button is the next stop', async ({ page, browserName }) => {
  await page.goto(origin);
  await expect(windowOf(page)).toBeFocused();
  // Safari only stops at buttons with Option.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(windowOf(page).getByRole('button')).toBeFocused();
});

test('signs out by keyboard, after the game has done its work', async ({ page }) => {
  await page.goto(origin);
  await windowOf(page).getByRole('button', { name: 'Sign out' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('tgl-ban')).toHaveCount(0);
  expect(asked).toContain('POST /account/out?side=beta');
  await page.waitForFunction(() => globalThis.seen.account.view?.state === 'signed-out');
  expect(
    await page.evaluate(() => [sessionStorage.getItem('loads'), sessionStorage.getItem('saved')]),
  ).toEqual(['2', 'yes']);
});

test('signs out by click, even if the game can no longer do its work', async ({ page }) => {
  await page.goto(`${origin}/#broken`);
  await windowOf(page).getByRole('button', { name: 'Sign out' }).click();
  await expect(page.locator('tgl-ban')).toHaveCount(0);
});

test('says so when signing out fails, and lets the player try again', async ({ page }) => {
  await page.goto(origin);
  const button = windowOf(page).getByRole('button', { name: 'Sign out' });
  await expect(button).toBeVisible();
  view = undefined;
  await button.click();
  await expect(windowOf(page).getByRole('alert')).toHaveText("You couldn't be signed out. Try again.");
  view = BANNED;
  await button.click();
  await expect(page.locator('tgl-ban')).toHaveCount(0);
});

test('opens during the game when the server refuses a request, and reloads when the ban is over', async ({
  page,
}) => {
  view = PLAYING;
  await page.goto(origin);
  await page.evaluate(() => globalThis.seen.account.ready);
  await page.getByRole('button', { name: 'Build' }).click();
  expect(await page.evaluate(() => globalThis.seen.heard)).toContain('click');
  view = BANNED;
  await page.evaluate(() => {
    for (let count = 0; count < 50; count += 1) globalThis.seen.account.heard({ status: 403 });
  });
  await expect(windowOf(page)).toBeVisible();
  expect(asked).toHaveLength(2);
  expect(await eventsOf(page)).toEqual(['nothing > signed-in', 'stop', 'signed-in > banned']);

  view = PLAYING;
  await page.evaluate(() => globalThis.seen.account.refresh()).catch(() => undefined);
  await expect(page.locator('tgl-ban')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('loads'))).toBe('2');
});

test('fits a small phone, also with a long reason', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  view = { ...BANNED, reason: `${'x'.repeat(120)} ${'and more of it '.repeat(30)}` };
  await page.goto(origin);
  const dialog = windowOf(page);
  await expect(dialog).toBeVisible();
  const sizes = await dialog.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    return {
      left,
      right,
      top,
      bottom,
      scrolled: element.scrollTop,
      overflow: element.scrollWidth - element.clientWidth,
    };
  });
  expect(sizes.left).toBeGreaterThanOrEqual(0);
  expect(sizes.right).toBeLessThanOrEqual(320);
  expect(sizes.top).toBeGreaterThanOrEqual(0);
  expect(sizes.bottom).toBeLessThanOrEqual(480);
  expect(sizes.overflow).toBe(0);
  expect(sizes.scrolled).toBe(0);
  await dialog.getByRole('button').click();
  await expect(page.locator('tgl-ban')).toHaveCount(0);
});

test('does not move for players who asked for that', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(origin);
  await expect(windowOf(page)).toBeVisible();
  expect(await windowOf(page).evaluate((element) => getComputedStyle(element).animationName)).toBe('none');
});
