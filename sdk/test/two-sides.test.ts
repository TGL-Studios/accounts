import { expect, test } from 'vitest';
import { Browser } from './support/browser.ts';
import { startGames } from './support/game.ts';

test('the normal game and the beta keep apart on one host', async () => {
  const [normal, beta] = await startGames(['game', 'game-beta']);
  if (normal === undefined || beta === undefined) throw new Error('A side is missing.');
  const browser = new Browser();
  const { origin, service } = normal;
  const signIn = async (side: string, username: string): Promise<string> => {
    service.username = username;
    const to = encodeURIComponent(`/?side=${side}`);
    const back = await browser.next(await browser.next(`${origin}/account/in?side=${side}&to=${to}`));
    return browser.next(back);
  };
  const view = async (side: string): Promise<unknown> =>
    (await browser.open(`${origin}/account?side=${side}`)).json();

  expect(await signIn('game', 'Ada')).toBe(`${origin}/?side=game&signed=in`);
  expect(await view('game-beta')).toMatchObject({ state: 'signed-out' });
  expect(await signIn('game-beta', 'Bea')).toBe(`${origin}/?side=game-beta&signed=in`);
  expect([...browser.cookies.keys()].toSorted()).toEqual(['game', 'game-beta']);
  expect(await view('game')).toMatchObject({ username: 'Ada' });
  expect(await view('game-beta')).toMatchObject({ username: 'Bea' });

  // Both cookies come with every request, and neither fits the other side.
  const [ada, bea] = [browser.cookies.get('game') ?? '', browser.cookies.get('game-beta') ?? ''];
  const swapped = new Browser();
  swapped.cookies.set('game', bea).set('game-beta', ada);
  for (const side of ['game', 'game-beta']) {
    const response = await swapped.open(`${origin}/account?side=${side}`);
    expect(await response.json()).toMatchObject({ state: 'signed-out' });
  }

  await browser.open(`${origin}/account/out?side=game`, { method: 'POST', headers: { Origin: origin } });
  expect(await view('game')).toMatchObject({ state: 'signed-out' });
  expect(await view('game-beta')).toMatchObject({ username: 'Bea' });
  service.ban('Bea');
  await beta.readChanges();
  expect(beta.disconnected).toEqual([service.idOf('Bea')]);
  expect(normal.disconnected).toEqual([]);
});

test('sign-ins to both sides can overlap', async () => {
  const [normal] = await startGames(['game', 'game-beta']);
  if (normal === undefined) throw new Error('A side is missing.');
  const browser = new Browser();
  const { origin, service } = normal;
  service.username = 'Ada';
  const start = async (side: string): Promise<string> =>
    browser.next(await browser.next(`${origin}/account/in?side=${side}`));
  const links = [await start('game'), await start('game-beta')];
  for (const link of links) expect(await browser.next(link)).toBe(`${origin}/?signed=in`);
});
