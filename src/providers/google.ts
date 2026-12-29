import { parseObject, type JsonObject } from '../http/json';
import { providerRefusal } from '../http/refusal';
import { now } from '../settings';
import { swapCode } from './call';
import type { Provider } from './provider';

const ISSUER = 'https://accounts.google.com';

function claimsOf(idToken: unknown): JsonObject {
  const payload = typeof idToken === 'string' ? idToken.split('.')[1] : undefined;
  const claims =
    payload === undefined ? undefined : parseObject(Buffer.from(payload, 'base64url').toString());
  if (claims === undefined) throw providerRefusal('google');
  return claims;
}

export const google: Provider = {
  issuer: ISSUER,

  signInAddress(env, { state, challenge, nonce, redirectUri }) {
    const query = new URLSearchParams({
      client_id: env.googleId,
      redirect_uri: redirectUri,
      response_type: 'code',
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
    const client = { id: env.googleId, secret: env.googleSecret };
    const tokens = await swapCode('google', 'https://oauth2.googleapis.com/token', client, answer);
    // Google's own documentation says that a token straight from them over HTTPS needs no check of its signature.
    const { iss, aud, exp, sub, nonce } = claimsOf(tokens['id_token']);
    const isForUs = (iss === ISSUER || iss === 'accounts.google.com') && aud === env.googleId;
    const isCurrent = typeof exp === 'number' && exp > now() && nonce === answer.nonce;
    if (!isForUs || !isCurrent || typeof sub !== 'string' || !/^[!-~]{1,255}$/u.test(sub)) {
      throw providerRefusal('google');
    }
    return { outerId: sub };
  },
};
