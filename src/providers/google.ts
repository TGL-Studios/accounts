import { parseObject, type JsonObject } from '../http/json';
import { providerRefusal } from '../http/refusal';
import { fromBase64url } from '../security/encoding';
import { now } from '../settings';
import { swapCode } from './call';
import type { Provider } from './provider';

const ISSUER = 'https://accounts.google.com';

function claimsOf(idToken: unknown): JsonObject {
  const payload = typeof idToken === 'string' ? fromBase64url(idToken.split('.')[1] ?? '') : undefined;
  return parseObject(new TextDecoder().decode(payload)) ?? {};
}

export const google: Provider = {
  issuer: ISSUER,

  signInAddress(env, { state, challenge, nonce, redirectUri }) {
    const query = new URLSearchParams({
      client_id: env.GOOGLE_ID,
      redirect_uri: redirectUri,
      response_type: 'code',
      // Without "profile", Google never sends us a name or a picture.
      scope: 'openid',
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${query.toString()}`;
  },

  async identify(env, answer) {
    const client = { id: env.GOOGLE_ID, secret: env.GOOGLE_SECRET };
    const tokens = await swapCode('google', 'https://oauth2.googleapis.com/token', client, answer);
    // The token comes straight from Google over HTTPS, so Google says its signature needs no check.
    const { iss, aud, exp, sub, nonce } = claimsOf(tokens['id_token']);
    const isForUs = (iss === ISSUER || iss === 'accounts.google.com') && aud === env.GOOGLE_ID;
    const isCurrent = typeof exp === 'number' && exp > now() && nonce === answer.nonce;
    if (!isForUs || !isCurrent || typeof sub !== 'string' || !/^[!-~]{1,255}$/u.test(sub)) {
      throw providerRefusal('google');
    }
    return sub;
  },
};
