import type { Env } from '../env';

type SignInRequest = { state: string; challenge: string; nonce: string; redirectUri: string };
export type SignInAnswer = {
  query: URLSearchParams;
  state: string;
  verifier: string;
  nonce: string;
  redirectUri: string;
};

export type Person = { outerId: string; answer?: string };

export type Provider = {
  issuer: string | undefined;
  signInAddress: (env: Env, request: SignInRequest) => string;
  identify: (env: Env, answer: SignInAnswer) => Promise<Person>;
};
