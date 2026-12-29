import { providerRefusal } from '../http/refusal';
import { askForObject, swapCode } from './call';
import type { Provider } from './provider';

export const discord: Provider = {
  issuer: 'https://discord.com',

  signInAddress(env, { state, challenge, redirectUri }) {
    const query = new URLSearchParams({
      client_id: env.discordId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'identify',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });
    return `https://discord.com/oauth2/authorize?${query.toString()}`;
  },

  async identify(env, answer) {
    const client = { id: env.discordId, secret: env.discordSecret };
    const { access_token: token } = await swapCode(
      'discord',
      'https://discord.com/api/oauth2/token',
      client,
      answer,
    );
    if (typeof token !== 'string') throw providerRefusal('discord');
    const { id } = await askForObject('discord', 'https://discord.com/api/users/@me', {
      headers: { authorization: `Bearer ${token}` },
    });
    if (typeof id !== 'string' || !/^\d{15,22}$/u.test(id)) throw providerRefusal('discord');
    return { outerId: id };
  },
};
