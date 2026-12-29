const EVERYWHERE: Readonly<Record<string, string>> = {
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), geolocation=(), microphone=(), payment=()',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=63072000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};
const NOTHING_ELSE = "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const TURNSTILE = 'https://challenges.cloudflare.com';

/** For everything the code answers itself, which can be about one player. */
export const ANSWER_HEADERS: Readonly<Record<string, string>> = {
  ...EVERYWHERE,
  'cache-control': 'no-store',
  'content-security-policy': `default-src 'none'; ${NOTHING_ELSE}`,
};

/** For files, which are the same for everybody. Only the page that makes an account needs the check for bots. */
export function fileHeaders(address: string): Readonly<Record<string, string>> {
  const [script, frame] =
    address === '/username' ? [`'self' ${TURNSTILE}`, `frame-src ${TURNSTILE}; `] : ["'self'", ''];
  const own = "style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'";
  return {
    ...EVERYWHERE,
    'content-security-policy': `default-src 'none'; script-src ${script}; ${frame}${own}; ${NOTHING_ELSE}`,
  };
}
