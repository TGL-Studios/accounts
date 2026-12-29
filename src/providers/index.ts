import type { Env } from '../env';
import { discord } from './discord';
import { google } from './google';
import { PROVIDER_NAMES, type ProviderName } from '../../shared/answers';
import type { Provider } from './provider';
import { steam } from './steam';

export const PROVIDERS: Readonly<Record<ProviderName, Provider>> = { google, discord, steam };

export const isProviderName = (text: string): text is ProviderName =>
  PROVIDER_NAMES.some((name) => name === text);

export const redirectUriOf = (env: Env, name: ProviderName): string => `${env.origin}/account/back/${name}`;
