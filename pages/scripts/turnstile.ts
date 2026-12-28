import { Refused } from './ask';

type Turnstile = {
  render: (place: string, options: Record<string, string>) => string;
  getResponse: (widget: string) => string | undefined;
  reset: (widget: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

function loadTurnstile(): Promise<Turnstile> {
  return new Promise((resolve, reject) => {
    const refuse = (): void => {
      reject(new Refused('human'));
    };
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.addEventListener('error', refuse);
    script.addEventListener('load', () => {
      if (window.turnstile === undefined) refuse();
      else resolve(window.turnstile);
    });
    document.head.append(script);
  });
}

/** A token works once, so every try needs a new one. */
export async function askTurnstile(sitekey: string): Promise<{ token: () => string; renew: () => void }> {
  const turnstile = await loadTurnstile();
  const widget = turnstile.render('#human', {
    sitekey,
    action: 'create',
    theme: 'dark',
    size: 'flexible',
    appearance: 'interaction-only',
  });
  return {
    token: (): string => {
      const token = turnstile.getResponse(widget);
      if (token === undefined) throw new Refused('human');
      return token;
    },
    renew: (): void => {
      turnstile.reset(widget);
    },
  };
}
