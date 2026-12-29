import type { Env } from '../env';

type SignInRequest = { state: string; challenge: string; nonce: string; redirectUri: string };
export type SignInAnswer = {
  query: URLSearchParams;
  state: string;
  verifier: string;
  nonce: string;
  redirectUri: string;
};

/** `answer` names an answer that would work twice if nobody remembered it. */
export type Person = { outerId: string; answer?: string };

export type Provider = {
  issuer: string | undefined;
  signInAddress: (env: Env, request: SignInRequest) => string;
  /** Checks the answer, and says who it is about. */
  identify: (env: Env, answer: SignInAnswer) => Promise<Person>;
};
