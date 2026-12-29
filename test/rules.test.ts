import { describe, expect, it } from 'vitest';
import { isBadUsername } from '../src/accounts/usernames';
import { networkOf, siteOf } from '../src/security/limits';
import { seal, unseal } from '../src/security/sealing';
import { later, testEnv } from './support/environment';

describe('names', () => {
  it.each([
    'admin',
    'Adm1n',
    'ADMIN_Joe',
    'TGL',
    'tgl_support',
    'TGLStudios99',
    'n1gger',
    'xX_N1663R_Xx',
    'f_u_c_k',
    'fuuuuck',
    'nazi',
    'Steam',
    'h1tler88',
  ])('refuses %s', (name) => {
    expect(isBadUsername(name)).toBe(true);
  });
  it.each([
    'Bob',
    'raccoon',
    'grape_soda',
    'Badminton',
    'therapist',
    'Dickens',
    'Essex',
    'classic',
    'cocktail',
    'OpenIsland',
    'Bookkeeper',
    'modern',
    'B0b',
    'player123',
    'analyst',
  ])('allows %s', (name) => {
    expect(isBadUsername(name)).toBe(false);
  });
});

it('counts a household with IPv6 as one', () => {
  expect(networkOf('203.0.113.7')).toBe('203.0.113.7');
  expect(networkOf('2001:db8:1:2:aaaa::1')).toBe(networkOf('2001:0db8:0001:0002:bbbb:cccc:dddd:eeee'));
  expect(networkOf('2001:db8:1:2::1')).not.toBe(networkOf('2001:db8:1:3::1'));
  expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0');
  expect(siteOf('2001:db8:1:3::1')).toBe(siteOf('2001:db8:1:ffff::'));
  expect(siteOf('203.0.113.7')).toBeUndefined();
});

describe('encrypted cookies', () => {
  const banned = { step: 'banned', until: 1, reason: null } as const;

  it('open only for their own purpose, unchanged, and in time', () => {
    const env = testEnv();
    const sealed = seal(env, 'proof', banned, 60);
    expect(unseal(env, 'proof', sealed)).toEqual(banned);
    expect(unseal(env, 'flow', sealed)).toBeUndefined();
    expect(unseal(env, 'proof', `A${sealed}`)).toBeUndefined();
    later(61);
    expect(unseal(env, 'proof', sealed)).toBeUndefined();
  });
});
