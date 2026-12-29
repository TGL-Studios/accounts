/** Something the person who typed the command has to know. */
export class Mistake extends Error {}

export const requireSame = (isSame: boolean): void => {
  if (!isSame)
    throw new Mistake('Something about this player has just changed, so nothing was done. Try again.');
};
