import type { Env } from '../../src/env';
import { Browser } from './browser';
import { testEnv } from './environment';
import { World } from './world';

type Players = { world: World; env: Env; bob: Browser; ann: Browser };

/** Two people with a browser each, and nothing stored yet. */
export function newPlayers(): Players {
  const world = new World();
  const env = testEnv();
  return { world, env, bob: new Browser(world, env), ann: new Browser(world, env) };
}
