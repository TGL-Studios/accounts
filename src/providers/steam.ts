import { Refusal } from '../http/refusal';
import { limitBy } from '../security/limits';
import { LASTS, now } from '../settings';
import { askProvider, form } from './call';
import type { Provider } from './provider';

const LOGIN = 'https://steamcommunity.com/openid/login';
const NAMESPACE = 'http://specs.openid.net/auth/2.0';
const CLAIMED_ID = /^https?:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/u;
const MUST_BE_SIGNED = [
  'op_endpoint',
  'claimed_id',
  'identity',
  'return_to',
  'response_nonce',
  'assoc_handle',
];

const returnTo = (redirectUri: string, state: string): string => `${redirectUri}?state=${state}`;

/** Seconds since Steam made the answer. The nonce begins with the time, such as 2026-12-28T18:00:00Z. */
const ageOf = (nonce: string): number => now() - Date.parse(nonce.slice(0, 20)) / 1000;

/** Steam still uses OpenID 2.0: no secret and no token, only an answer that Steam confirms when asked. */
export const steam: Provider = {
  issuer: undefined,

  signInAddress(env, { state, redirectUri }) {
    const query = new URLSearchParams({
      'openid.ns': NAMESPACE,
      'openid.mode': 'checkid_setup',
      'openid.return_to': returnTo(redirectUri, state),
      'openid.realm': env.origin,
      'openid.identity': `${NAMESPACE}/identifier_select`,
      'openid.claimed_id': `${NAMESPACE}/identifier_select`,
    });
    return `${LOGIN}?${query.toString()}`;
  },

  async identify(env, { query, state, redirectUri }) {
    const sent = [...query].filter(([name]) => name.startsWith('openid.'));
    const fields = Object.fromEntries(sent);
    const signed = (fields['openid.signed'] ?? '').split(',');
    const steamId = CLAIMED_ID.exec(fields['openid.claimed_id'] ?? '')?.[1];
    const nonce = fields['openid.response_nonce'] ?? '';
    const isWhatWeAskedFor =
      Object.keys(fields).length === sent.length &&
      fields['openid.ns'] === NAMESPACE &&
      fields['openid.mode'] === 'id_res' &&
      fields['openid.op_endpoint'] === LOGIN &&
      fields['openid.return_to'] === returnTo(redirectUri, state) &&
      fields['openid.identity'] === fields['openid.claimed_id'] &&
      MUST_BE_SIGNED.every((name) => signed.includes(name)) &&
      Math.abs(ageOf(nonce)) < LASTS.flow;
    if (!isWhatWeAskedFor || steamId === undefined) throw new Refusal('old');

    const question = form({ ...fields, 'openid.mode': 'check_authentication' });
    const ask = (): Promise<string> => askProvider('steam', LOGIN, question);
    // In our test over three hours, one of 60 tries got a 502.
    const verdict = await ask().catch(ask);
    if (!verdict.split('\n').includes('is_valid:true')) throw new Refusal('old');
    // Only now, or anybody could use up the tries of somebody else's Steam account.
    limitBy(env, `steam:${steamId}`, 10);
    return { outerId: steamId, answer: `steam:${nonce}` };
  },
};
