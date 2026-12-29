import { randomInt } from 'node:crypto';
import { expect, test } from './visitor';

const authorize = (state: string): string => {
  const query = new URLSearchParams({
    client_id: 'cities',
    redirect_uri: 'http://127.0.0.1:8792/account/back/tgl',
    response_type: 'code',
    state,
    code_challenge: 'A'.repeat(43),
    code_challenge_method: 'S256',
  });
  return `/account/authorize?${query.toString()}`;
};

test('signs up, says what is wrong with a name, and signs out', async ({ visitor, page }) => {
  await visitor.signIn('Google');
  const username = page.getByLabel('Username');
  await expect(username).toBeFocused();
  await username.fill('a');
  await visitor.press('Create account');
  await expect(page.getByRole('alert')).toContainText('Use 3 to 20 letters');
  await username.fill(visitor.username);
  await page.keyboard.press('Enter');
  await page.waitForURL('**/second');
  await visitor.press('Not now');
  await visitor.seesAccount();
  await expect(page).toHaveTitle('TGL | Your account');
  await visitor.press('Sign out');
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  await expect(page).toHaveTitle('TGL | Sign in');
});

test('asks the server nothing for a stranger', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).pathname));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign in with Steam' })).toBeVisible();
  expect(asked.filter((path) => path.startsWith('/account'))).toEqual([]);
});

test('comes from a game and goes back to it', async ({ visitor, page }) => {
  await page.goto(authorize('first'));
  await visitor.press('Sign in with Steam');
  await visitor.returnFrom();
  await page.getByLabel('Username').fill(visitor.username);
  await visitor.press('Create account');
  await visitor.press('Not now');
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:8792\/account\/back\/tgl\?code=[\w.-]+&state=first&iss=/u);

  await page.goto(authorize('second'));
  await visitor.press(`Continue as ${visitor.username}`);
  await page.waitForURL(/code=[\w.-]+&state=second/u);

  await page.goto(authorize('third'));
  await visitor.press('Back to the game');
  await page.waitForURL(/error=access_denied&state=third/u);
});

test('changes the username once in 30 days', async ({ visitor, page }) => {
  await visitor.signUp();
  await page.goto('/');
  await visitor.press('Change username');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('textbox').fill(`${visitor.username}_2`);
  await visitor.press('Save');
  await visitor.seesAccount(`${visitor.username}_2`);
  await expect(page.getByText(/^You can change your username again on/u)).toBeVisible();
});

test('links a second way, and unlinks the first', async ({ visitor, page }) => {
  await visitor.signUp();
  await visitor.press('Sign in with Google');
  await visitor.returnFrom();
  await visitor.seesAccount();
  await page.getByRole('listitem').filter({ hasText: 'Discord' }).getByRole('button').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Unlink' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Unlink' })).toHaveCount(0);
});

test('merges two accounts and keeps the chosen name', async ({ visitor, page }) => {
  const other = String(randomInt(1e9, 1e10));
  await visitor.signUp('Google', other);
  await page.context().clearCookies();
  await visitor.signIn('Discord');
  await page.getByLabel('Username').fill(`${visitor.username}_b`);
  await visitor.press('Create account');
  await visitor.press('Sign in with Google');
  await visitor.returnFrom(other);
  await page.getByLabel(visitor.username, { exact: true }).check();
  await visitor.press('Merge');
  await visitor.seesAccount();
  await expect(page.getByRole('button', { name: 'Unlink' })).toHaveCount(2);
});

test('deletes the account, and keeps it after all', async ({ visitor, page }) => {
  await visitor.signUp();
  await page.goto('/');
  await visitor.press('Delete account');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await visitor.press('Delete account');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByRole('button', { name: 'Sign in with Discord' })).toBeVisible();
  await visitor.signIn('Discord');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Keep ${visitor.username}?`);
  await visitor.press('Keep account');
  await visitor.seesAccount();
});

test('adds a passkey and signs in with it', async ({ visitor, page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chrome can pretend to have a fingerprint reader.');
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('WebAuthn.enable');
  await devtools.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await visitor.signUp();
  await visitor.press('Add a passkey');
  await visitor.seesAccount();
  await expect(page.getByText(/^Passkey \(/u)).toBeVisible();
  await visitor.press('Sign out');
  await visitor.press('Use a passkey');
  await visitor.seesAccount();
});

test('asks who is there before an old sign-in deletes anything, then goes on', async ({ visitor, page }) => {
  await visitor.signUp();
  // The server says when a sign-in is too old. Its own tests cover that.
  await page.route('**/account/me', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), fresh: false } });
  });
  await page.goto('/');
  await visitor.press('Delete account');
  await expect(page.getByRole('dialog')).toHaveAccessibleName("Confirm it's you");
  await expect(page.getByRole('dialog').getByRole('button')).toHaveText(['Sign in with Discord', 'Cancel']);
  await page.unroute('**/account/me');
  await visitor.press('Sign in with Discord');
  await visitor.returnFrom();
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Delete account?');
  await expect(page.getByRole('dialog')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('offers only sign-in methods that are not linked yet, and none looks chosen', async ({
  visitor,
  page,
}) => {
  await visitor.signUp();
  await page.goto('/');
  await visitor.press('Add another');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button')).toHaveText([
    'Sign in with Google',
    'Sign in with Steam',
    'Add a passkey',
    'Cancel',
  ]);
  await expect(dialog).toBeFocused();
});

test('says when to come back after too many sign-ins, also when the firewall stops them', async ({
  visitor,
  page,
}) => {
  await page.goto('/problem?why=too-often');
  await expect(page.getByRole('heading')).toHaveText(
    "You've signed in too many times. Try again in an hour.",
  );
  await page.getByRole('link', { name: 'Try again' }).click();
  await page.route('**/account/start', (route) =>
    route.fulfill({ status: 429, contentType: 'text/html', body: '<h1>Rate limited</h1>' }),
  );
  await visitor.press('Sign in with Google');
  await expect(page.getByRole('alert')).toHaveText('Too many attempts. Try again in a minute.');
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeEnabled();
});

test('opens the links at the bottom in a new tab', async ({ page }) => {
  await page.goto('/');
  const links = page.getByRole('contentinfo').getByRole('link');
  await expect(links).toHaveText(['privacy', 'terms', 'src']);
  for (const link of await links.all()) await expect(link).toHaveAttribute('target', '_blank');
});

test('says what went wrong, and nothing an attacker writes', async ({ page }) => {
  await page.goto('/problem?why=provider&provider=steam');
  await expect(page.getByRole('heading')).toHaveText(
    "Steam isn't responding. Try again or use another method.",
  );
  await page.goto('/problem?why=<b>free&provider=<b>coins');
  await expect(page.getByRole('heading')).toHaveText('Something went wrong. Try again.');
});

test('fits every page in a small window', async ({ visitor, page }) => {
  await visitor.signUp();
  await page.setViewportSize({ width: 320, height: 480 });
  for (const path of ['/', '/?switch', '/second', '/privacy', '/terms', '/problem']) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
