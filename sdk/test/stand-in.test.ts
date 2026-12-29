import { expect, onTestFinished, test } from 'vitest';
import { sha256 } from '../src/server/crypto.ts';
import { StandIn } from '../src/stand-in/index.ts';
import { startGame } from './support/game.ts';

const VERIFIER = 'v'.repeat(43);
const HERE = 'http://localhost:1/back';
const CLIENTS = [
  { id: 'one', secrets: ['s1'], returnAddress: HERE },
  { id: 'two', secrets: ['s2'], returnAddress: HERE },
];

async function openStandIn(): Promise<StandIn> {
  const standIn = await StandIn.open({ clients: structuredClone(CLIENTS) });
  onTestFinished(() => standIn.close());
  return standIn;
}

function authorize(standIn: StandIn, changes: Record<string, string> = {}): Promise<Response> {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: 'one',
    redirect_uri: HERE,
    state: 'st',
    code_challenge: sha256(VERIFIER),
    code_challenge_method: 'S256',
    ...changes,
  });
  return fetch(`${standIn.origin}/account/authorize?${query.toString()}`, { redirect: 'manual' });
}

const answerOf = ({ headers }: Response): URLSearchParams =>
  new URL(headers.get('Location') ?? 'x:').searchParams;

async function exchange(
  standIn: StandIn,
  changes: Record<string, string> = {},
  login = 'one:s1',
): Promise<[number, unknown]> {
  const code = answerOf(await authorize(standIn)).get('code') ?? '';
  const response = await fetch(`${standIn.origin}/account/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(login)}` },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: VERIFIER,
      redirect_uri: HERE,
      ...changes,
    }),
  });
  const answer = (await response.json()) as { error?: string };
  return [response.status, answer.error];
}

test('is as strict as the service about where a sign-in starts', async () => {
  const standIn = await openStandIn();
  standIn.username = 'Ada';
  for (const changes of [
    { client_id: 'x' },
    { redirect_uri: `${HERE}/` },
    { state: '' },
    { state: 'x'.repeat(513) },
  ]) {
    expect((await authorize(standIn, changes)).status, JSON.stringify(changes)).toBe(400);
  }
  for (const changes of [
    { response_type: 'token' },
    { code_challenge_method: 'plain' },
    { code_challenge: 'x' },
  ]) {
    expect(answerOf(await authorize(standIn, changes)).get('error')).toBe('invalid_request');
  }
});

test('is as strict as the service about codes', async () => {
  const standIn = await openStandIn();
  standIn.username = 'Ada';
  expect(await exchange(standIn)).toEqual([200, undefined]);
  expect(await exchange(standIn, {}, 'one:s2')).toEqual([401, 'invalid_client']);
  expect(await exchange(standIn, {}, 'two:s2')).toEqual([400, 'invalid_grant']);
  expect(await exchange(standIn, { code: 'x' })).toEqual([400, 'invalid_grant']);
  expect(await exchange(standIn, { code_verifier: 'w'.repeat(43) })).toEqual([400, 'invalid_grant']);
  expect(await exchange(standIn, { redirect_uri: 'http://localhost:1/other' })).toEqual([
    400,
    'invalid_grant',
  ]);
  expect(await exchange(standIn, { code_verifier: 'short' })).toEqual([400, 'invalid_request']);
  expect(await exchange(standIn, { after: '-1' })).toEqual([400, 'invalid_request']);
  expect(await exchange(standIn, { grant_type: 'password' })).toEqual([400, 'unsupported_grant_type']);
});

test('asks for a name if none is set', async () => {
  const standIn = await openStandIn();
  const page = await (await authorize(standIn, { state: '"><script>' })).text();
  expect(page).toContain('name="username"');
  expect(page).not.toContain('<script>');
  expect(answerOf(await authorize(standIn, { username: 'Bea' })).get('code')).toBeTruthy();
  expect(answerOf(await authorize(standIn, { cancel: '1' })).get('error')).toBe('access_denied');
});

test('works while a secret is being changed', async () => {
  const game = await startGame();
  const [client] = game.service.clients;
  client?.secrets.unshift('the-next-secret');
  const browser = await game.signIn('Ada');
  expect(await game.view(browser)).toMatchObject({ state: 'signed-in' });
  // The game still has the old one, so its codes are no longer sealed for it.
  client?.secrets.pop();
  game.service.username = 'Bea';
  await browser.next(await game.leave(browser));
  expect(game.exchanges()).toBe(1);
});
