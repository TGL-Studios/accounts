import type { ProviderName, Reason } from '../../shared/answers';
import type { Details } from './ask';

export const PROVIDER_LABELS: Readonly<Record<ProviderName, string>> = {
  google: 'Google',
  discord: 'Discord',
  steam: 'Steam',
};

const isProviderName = (value: unknown): value is ProviderName =>
  typeof value === 'string' && Object.hasOwn(PROVIDER_LABELS, value);

const DATE = new Intl.DateTimeFormat('en-US', { dateStyle: 'long' });
export const dateOf = (seconds: number): string => DATE.format(seconds * 1000);

const MESSAGES: Readonly<Record<Reason, string>> = {
  address: 'Page not found.',
  banned: 'Your account is banned.',
  full: "We can't create more accounts today. Try again tomorrow.",
  game: "This link from the game doesn't work. Go back and try again.",
  human: 'Verification failed. Reload the page and try again.',
  invalid_client: 'Something went wrong. Try again.',
  last: 'Keep at least one Google, Discord, or Steam account linked.',
  'name-bad': "This username isn't allowed.",
  'name-form': 'Use 3 to 20 letters, numbers, and underscores, with at least one letter.',
  'name-same': 'This is already your username.',
  'name-soon': "You can't change your username yet.",
  'name-taken': 'This username is taken.',
  'not-fresh': 'Sign in again to continue.',
  'not-yours': "That isn't linked to this account.",
  old: 'Your sign-in expired. Try again.',
  passkey: "This passkey didn't work. Try again or use another method.",
  provider: "The sign-in service isn't responding. Try again or use another method.",
  request: 'Something went wrong. Try again.',
  'signed-out': "You're signed out.",
  taken: "This is linked to another account that can't be merged right now.",
  'too-many': 'Too many attempts. Try again in a minute.',
  'too-often': "You've signed in too many times. Try again in an hour.",
  unavailable: 'Sign-in is unavailable right now. Try again in a few minutes.',
};

const isReason = (text: string): text is Reason => Object.hasOwn(MESSAGES, text);
export const reasonFrom = (text: string): Reason => (isReason(text) ? text : 'request');

export function messageFor(reason: Reason, details: Details): string {
  const { provider, at } = details;
  if (reason === 'provider' && isProviderName(provider)) {
    return `${PROVIDER_LABELS[provider]} isn't responding. Try again or use another method.`;
  }
  if (reason === 'name-soon' && typeof at === 'number')
    return `You can change your username again on ${dateOf(at)}.`;
  return MESSAGES[reason];
}
