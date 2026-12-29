import type { Outcome } from '../view.ts';

const OUTCOMES: readonly string[] = ['in', 'cancelled', 'failed', 'down'] satisfies Outcome[];

const isOutcome = (text: string): text is Outcome => OUTCOMES.includes(text);

const isMark = (part: string): boolean => /^signed(?:=|$)/u.test(part);

/** The page's address without what a sign-in has added to it. The rest stays as the game wrote it. */
export function plainAddress(): URL {
  const url = new URL(location.href);
  const parts = url.search.slice(1).split('&');
  url.search = parts.filter((part) => part !== '' && !isMark(part)).join('&');
  return url;
}

/** How signing in went, if the player is just back from it. Only works once, so that reloading the page doesn't repeat it. */
export function takeOutcome(): Outcome | undefined {
  const mark = location.search
    .slice(1)
    .split('&')
    .findLast((part) => isMark(part));
  if (mark === undefined) return undefined;
  history.replaceState(history.state, '', plainAddress());
  const outcome = mark.slice('signed='.length);
  return isOutcome(outcome) ? outcome : undefined;
}
