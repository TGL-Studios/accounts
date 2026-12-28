type SignInRequest = { state: string; challenge: string; nonce: string; redirectUri: string };
export type SignInAnswer = {
  query: URLSearchParams;
  state: string;
  verifier: string;
  nonce: string;
  redirectUri: string;
};

export type Provider = {
  issuer: string | undefined;
  signInAddress: (env: Env, request: SignInRequest) => string;
  /** The provider's own ID for the person, after checking the answer. */
  identify: (env: Env, answer: SignInAnswer) => Promise<string>;
};
