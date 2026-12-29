import { randomBytes, randomInt } from 'node:crypto';
import { test as base, expect, type Page } from '@playwright/test';

type Provider = 'Google' | 'Discord' | 'Steam';

/** Somebody at a browser who has never been here. */
export class Visitor {
  readonly username = `T_${randomBytes(6).toString('hex')}`;
  readonly #id = `7656119${String(randomInt(1e9, 1e10))}`;

  constructor(readonly page: Page) {}

  press = (name: string): Promise<void> => this.page.getByRole('button', { name, exact: true }).click();

  /** The stand-in shows a list of people. This one isn't on it, so nobody else has the account. */
  async returnFrom(id = this.#id): Promise<void> {
    await this.page.waitForURL('**/stand-in?**');
    const to = new URL(this.page.url()).searchParams.get('to') ?? '';
    await this.page.goto(`/stand-in/as?${new URLSearchParams({ to, id }).toString()}`);
  }

  async signIn(provider: Provider, id?: string): Promise<void> {
    await this.page.goto('/?switch');
    await this.press(`Sign in with ${provider}`);
    await this.returnFrom(id);
  }

  async signUp(provider: Provider = 'Discord', id?: string): Promise<void> {
    await this.signIn(provider, id);
    await this.page.getByLabel('Username').fill(this.username);
    await this.page.keyboard.press('Enter');
    await this.page.waitForURL('**/second');
  }

  async seesAccount(username = this.username): Promise<void> {
    await expect(this.page.getByRole('heading', { level: 1 })).toHaveText(username);
  }
}

export const test = base.extend<{ visitor: Visitor }>({
  visitor: async ({ page }, use) => {
    // Its own address, so the limits of one test don't stop another.
    const ip = `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(256))}`;
    await page.setExtraHTTPHeaders({ 'cf-connecting-ip': ip });
    const broken: string[] = [];
    page.on('pageerror', ({ message }) => broken.push(message));
    page.on('console', (message) => {
      if (message.text().includes('Content Security Policy')) broken.push(message.text());
    });
    await use(new Visitor(page));
    expect(broken).toEqual([]);
  },
});

export { expect } from '@playwright/test';
